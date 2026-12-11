#!/bin/sh
# MC-Browser private windows connect through Tor: make sure the Tor service runs.
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    systemctl enable --now tor.service >/dev/null 2>&1 || true
fi
