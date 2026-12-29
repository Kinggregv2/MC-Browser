/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/* global ExtensionAPI, Services, ChromeUtils, PathUtils, IOUtils */

// The MCOS Store puts an extension in <data>/mcos-store/browser-extensions/<extension id>.xpi.
// It's installed here without questions, but only with an MCOS signature (any program can write
// to that folder). Taking the file away removes the extension, and removing the extension in the
// browser takes the file away. status.json there tells the Store how it went.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  McosSignature: "resource://gre/modules/addons/McosSignature.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  clearInterval: "resource://gre/modules/Timer.sys.mjs",
});

const PREF = "mcbrowser.store.extensions"; // {id: {stamp: the file this profile handled, ours: the Store put it in}}
const EVERY_MS = 4000;

function folder() {
  // the same place as DATA in the Store's mcos_store_catalog.py, on every system
  const data =
    Services.env.get("XDG_DATA_HOME") ||
    PathUtils.join(
      Services.dirsvc.get("Home", Ci.nsIFile).path,
      ".local",
      "share"
    );
  return PathUtils.join(data, "mcos-store", "browser-extensions");
}

function handled() {
  try {
    return JSON.parse(Services.prefs.getStringPref(PREF, "{}")) || {};
  } catch (e) {
    return {};
  }
}

function remember(id, entry) {
  const all = handled();
  if (entry) {
    all[id] = entry;
  } else {
    delete all[id];
  }
  Services.prefs.setStringPref(PREF, JSON.stringify(all));
}

async function tell(id, answer) {
  const file = PathUtils.join(folder(), "status.json");
  let status = {};
  try {
    status = (await IOUtils.readJSON(file)) || {};
  } catch (e) {}
  if (answer) {
    status[id] = answer;
  } else {
    delete status[id];
  }
  await IOUtils.writeJSON(file, status, { tmpPath: file + ".tmp" });
}

/** Installs one file. Returns what to tell the Store. */
async function add(id, path) {
  const { AddonManager } = lazy;
  if (!lazy.McosSignature.available) {
    return { state: "refused", reason: "no-mcos-signatures" };
  }
  if ((await lazy.McosSignature.check(path)) != "signed") {
    return { state: "refused", reason: "signature" };
  }
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  const install = await AddonManager.getInstallForFile(
    file,
    "application/x-xpinstall",
    { source: "mcos-store" }
  );
  if (!install || install.error || !install.addon) {
    // not for this browser version, or not an extension at all
    return { state: "refused", reason: "incompatible", code: install?.error };
  }
  if (install.addon.id != id || install.addon.type != "extension") {
    install.cancel();
    return { state: "refused", reason: "wrong-id" };
  }
  await install.install();
  const addon = await AddonManager.getAddonByID(id);
  if (!addon) {
    return { state: "refused", reason: "incompatible" };
  }
  // new versions come from the Store: never from someone who took the same id on Mozilla's site
  addon.applyBackgroundUpdates = AddonManager.AUTOUPDATE_DISABLE;
  return { state: "installed", version: addon.version };
}

let checking = false;
let removing = new Set(); // being removed because the Store took the file away

async function check() {
  if (checking || Services.startup.shuttingDown) {
    return;
  }
  checking = true;
  try {
    const dir = folder();
    if (!(await IOUtils.exists(dir))) {
      return;
    }
    const here = new Set();
    for (const path of await IOUtils.getChildren(dir)) {
      const name = PathUtils.filename(path);
      if (!name.endsWith(".xpi")) {
        continue;
      }
      const id = name.slice(0, -4);
      here.add(id);
      const info = await IOUtils.stat(path);
      const stamp = `${info.size}-${info.lastModified}`;
      const before = handled()[id];
      if (before?.stamp == stamp) {
        continue;
      }
      let answer;
      try {
        answer = await add(id, path);
      } catch (e) {
        console.error(`MCOS Store: ${id}: ${e}`);
        answer = { state: "refused", reason: "failed", code: String(e) };
      }
      // (a refused new file leaves what the Store put in before)
      const ours = answer.state == "installed" || !!before?.ours;
      remember(id, { stamp, ours });
      await tell(id, { ...answer, file: info.size });
    }
    for (const [id, { ours }] of Object.entries(handled())) {
      if (!here.has(id)) {
        const addon = await lazy.AddonManager.getAddonByID(id);
        // (leave alone what was never from the Store, like a refused file's Mozilla-signed namesake)
        if (addon && ours) {
          removing.add(id);
          await addon.uninstall();
          removing.delete(id);
        }
        remember(id, null);
        await tell(id, null);
      }
    }
  } catch (e) {
    console.error(`MCOS Store extensions: ${e}`);
  } finally {
    checking = false;
  }
}

const listener = {
  async onUninstalled(addon) {
    if (removing.has(addon.id) || !handled()[addon.id]) {
      return;
    }
    remember(addon.id, null);
    await IOUtils.remove(PathUtils.join(folder(), addon.id + ".xpi"), {
      ignoreAbsent: true,
    });
    await tell(addon.id, null);
  },
};

let timer = null;

this.mcosStore = class extends ExtensionAPI {
  getAPI() {
    return {
      mcosStore: {
        async start() {
          if (timer) {
            return;
          }
          lazy.AddonManager.addAddonListener(listener);
          timer = lazy.setInterval(check, EVERY_MS);
          await check();
        },
      },
    };
  }

  onShutdown() {
    if (timer) {
      lazy.clearInterval(timer);
      timer = null;
      lazy.AddonManager.removeAddonListener(listener);
    }
  }
};
