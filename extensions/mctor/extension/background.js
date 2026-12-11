/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// Private windows go through Tor; normal windows are left alone.
const TOR = { type: "socks", host: "127.0.0.1", port: 9050, proxyDNS: true };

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
  details => ({ ...TOR, username: firstPartyHost(details), password: sessionKey }),
  { urls: ["<all_urls>"], incognito: true }
);

browser.proxy.onError.addListener(error => {
  console.error("MC-Browser Tor proxy error:", error.message);
});

// If Tor isn't running, private pages fail to load (nothing leaks). Say why.
let lastNotice = 0;
browser.webRequest.onErrorOccurred.addListener(
  details => {
    if (details.type !== "main_frame") {
      return;
    }
    if (!/PROXY_CONNECTION_REFUSED|PROXY_NOT_FOUND|UNKNOWN_PROXY/.test(details.error)) {
      return;
    }
    const now = Date.now();
    if (now - lastNotice < 30000) {
      return;
    }
    lastNotice = now;
    browser.notifications.create("mctor-not-running", {
      type: "basic",
      title: "Tor is not running",
      message:
        "Private windows only connect through Tor. Start it with: sudo systemctl enable --now tor",
    });
  },
  { urls: ["<all_urls>"], incognito: true }
);
