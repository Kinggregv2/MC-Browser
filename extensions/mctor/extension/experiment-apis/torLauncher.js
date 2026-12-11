/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/* global ExtensionAPI, Services, ChromeUtils, PathUtils, IOUtils */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
});

// MC-Browser's own Tor listens here; the system Tor service (9050) is the fallback.
const SOCKS_PORT = 9155;

let tor = null; // the running process
let status = { state: "stopped", bootstrap: 0, error: "" };
let starting = null;

async function findTor() {
  const isWin = Services.appinfo.OS === "WINNT";
  const exe = isWin ? "tor.exe" : "tor";
  const candidates = [];
  // 1. a Tor shipped next to the browser: <app dir>/tor/tor(.exe)
  const appDir = Services.dirsvc.get("GreBinD", Ci.nsIFile).path;
  candidates.push(PathUtils.join(appDir, "tor", exe));
  // 2. the system's Tor
  try {
    candidates.push(await lazy.Subprocess.pathSearch(exe));
  } catch (e) {}
  if (!isWin) {
    candidates.push("/usr/bin/tor", "/usr/sbin/tor", "/usr/local/bin/tor");
  }
  for (const path of candidates) {
    if (path && (await IOUtils.exists(path))) {
      return path;
    }
  }
  return null;
}

async function readLog(proc) {
  let line = "";
  for (;;) {
    let chunk;
    try {
      chunk = await proc.stdout.readString();
    } catch (e) {
      break;
    }
    if (!chunk) {
      break;
    }
    line += chunk;
    let parts = line.split("\n");
    line = parts.pop();
    for (const l of parts) {
      const m = l.match(/Bootstrapped (\d+)%/);
      if (m) {
        status.bootstrap = Number(m[1]);
        if (status.bootstrap === 100) {
          status.state = "ready";
        }
      }
      if (/\[(err|warn)\]/.test(l)) {
        status.error = l.replace(/^.*\[(err|warn)\]\s*/, "");
      }
    }
  }
}

async function startTor() {
  if (tor) {
    return status;
  }
  const torPath = await findTor();
  if (!torPath) {
    status = { state: "missing", bootstrap: 0, error: "Tor is not installed" };
    return status;
  }

  const dataDir = PathUtils.join(PathUtils.profileDir, "tor");
  await IOUtils.makeDirectory(dataDir, { permissions: 0o700 });
  // Empty config files so the system's /etc/tor/torrc is never read.
  const torrc = PathUtils.join(dataDir, "torrc");
  if (!(await IOUtils.exists(torrc))) {
    await IOUtils.writeUTF8(torrc, "");
  }

  status = { state: "starting", bootstrap: 0, error: "" };
  try {
    tor = await lazy.Subprocess.call({
      command: torPath,
      arguments: [
        "-f", torrc,
        "--defaults-torrc", torrc,
        "--DataDirectory", dataDir,
        "--SocksPort", `127.0.0.1:${SOCKS_PORT} IsolateSOCKSAuth`,
        "--ControlPort", "0",
        "--ClientOnly", "1",
        "--AvoidDiskWrites", "1",
        "--Log", "notice stdout",
        // Tor exits by itself if the browser goes away without stopping it.
        "--__OwningControllerProcess", String(Services.appinfo.processID),
      ],
      stderr: "stdout",
      workdir: dataDir,
    });
  } catch (e) {
    tor = null;
    status = { state: "failed", bootstrap: 0, error: String(e) };
    return status;
  }

  const proc = tor;
  readLog(proc);
  proc.wait().then(({ exitCode }) => {
    if (tor === proc) {
      tor = null;
      status.state = "stopped";
      if (exitCode) {
        status.error = status.error || `Tor exited with code ${exitCode}`;
      }
    }
  });
  return status;
}

this.torLauncher = class extends ExtensionAPI {
  getAPI() {
    return {
      torLauncher: {
        async start() {
          if (!starting) {
            starting = startTor().finally(() => {
              starting = null;
            });
          }
          await starting;
          return { ...status };
        },
        async status() {
          return { ...status };
        },
      },
    };
  }

  onShutdown() {
    if (tor) {
      tor.kill();
      tor = null;
    }
  }
};
