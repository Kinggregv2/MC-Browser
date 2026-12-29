#!/bin/sh
# Prints McosRoot.sys.mjs: the MCOS root certificate built into the browser, from
# mcos-signing-root.crt next to this script (the public half only; the same file as
# data/mcos-signing-root.crt in the MCOS-store repository). Without that file, only
# Mozilla's signatures count.
set -eu
cert="${1:-$(dirname "$0")/mcos-signing-root.crt}"
printf '/* Made by mcos-signing/root-module.sh */\nexport const MCOS_ROOT =\n  "'
if [ -f "$cert" ]; then
    sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' "$cert" | grep -v -- ----- | tr -d ' \r\n'
fi
printf '";\n'
