/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// Private windows go through Tor; normal windows are left alone.
// First MC-Browser's own Tor (started below), then the system Tor service.
// There is never a direct fallback: if neither is up, private pages don't load.
const OWN_TOR = { type: "socks", host: "127.0.0.1", port: 9155, proxyDNS: true };
const SYSTEM_TOR = { type: "socks", host: "127.0.0.1", port: 9050, proxyDNS: true };

// Tor gives every SOCKS username/password pair its own circuit, so each site
// gets a separate circuit, and a new random password each start gives new ones.
const sessionKey = crypto.randomUUID();

function firstPartyHost(details) {
  let url = details.url;
  if (details.type !== "main_frame") {
    const ancestors = details.frameAncestors;
    url = ancestors && ancestors.length
      ? ancestors[ancestors.length - 1].url
      : details.documentUrl || details.url;
  }
  try {
    return new URL(url).hostname || "other";
  } catch (e) {
    return "other";
  }
}

// Only private-window requests reach this listener; normal windows are untouched.
browser.proxy.onRequest.addListener(
  details => {
    const auth = { username: firstPartyHost(details), password: sessionKey };
    return [{ ...OWN_TOR, ...auth }, { ...SYSTEM_TOR, ...auth }];
  },
  { urls: ["<all_urls>"], incognito: true }
);

browser.proxy.onError.addListener(error => {
  console.error("MC-Browser Tor proxy error:", error.message);
});

// Start our own Tor as soon as the browser starts, so it's ready by the time
// a private window opens.
let torStatus = { state: "starting", bootstrap: 0, error: "" };
browser.torLauncher.start().then(
  s => {
    torStatus = s;
  },
  e => {
    torStatus = { state: "failed", bootstrap: 0, error: String(e) };
  }
);

function notify(title, message) {
  browser.notifications.create("mctor", { type: "basic", title, message });
}

// If a private page fails because Tor isn't reachable, say why.
let lastNotice = 0;
browser.webRequest.onErrorOccurred.addListener(
  async details => {
    if (details.type !== "main_frame") {
      return;
    }
    if (!/PROXY_CONNECTION_REFUSED|PROXY_NOT_FOUND|UNKNOWN_PROXY|SOCKS/.test(details.error)) {
      return;
    }
    const now = Date.now();
    if (now - lastNotice < 30000) {
      return;
    }
    lastNotice = now;
    torStatus = await browser.torLauncher.start(); // try again if it stopped
    if (torStatus.state === "missing") {
      notify(
        "Tor is not installed",
        "Private windows connect through Tor. Install the 'tor' package, then try again."
      );
    } else if (torStatus.state === "starting") {
      notify(
        "Tor is still connecting",
        `Connecting to the Tor network (${torStatus.bootstrap}%). Try again in a few seconds.`
      );
    } else {
      notify(
        "Tor isn't working",
        torStatus.error || "Private windows couldn't connect through Tor."
      );
    }
  },
  { urls: ["<all_urls>"], incognito: true }
);
