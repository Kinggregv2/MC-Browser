#!/bin/sh
# Turn the Linux tarball from `make package` into an RPM for Fedora.
# Usage: packaging/linux/build-rpm.sh <mcbrowser-*.tar.xz> <version> <release>
set -eu

tarball=$1
version=$2
release=$3
here=$(cd "$(dirname "$0")" && pwd)
branding="$here/../../themes/browser/branding/mcbrowser"

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

mkdir -p "$root/usr/lib64" "$root/usr/bin" "$root/usr/share/applications"
tar -xf "$tarball" -C "$root/usr/lib64"
ln -s /usr/lib64/mcbrowser/mcbrowser "$root/usr/bin/mcbrowser"
install -m644 "$here/mcbrowser.desktop" "$root/usr/share/applications/mcbrowser.desktop"
for n in 16 22 24 32 48 64 128 256; do
    install -Dm644 "$branding/default$n.png" "$root/usr/share/icons/hicolor/${n}x${n}/apps/mcbrowser.png"
done

fpm -s dir -t rpm \
    -n mcbrowser -v "$version" --iteration "$release" -a x86_64 \
    --license MPL-2.0 \
    --url https://github.com/Kinggregv2/MC-Browser \
    --description "MC-Browser: LibreWolf-based web browser that keeps history and cookies, with uBlock Origin and SponsorBlock" \
    -d gtk3 -d alsa-lib \
    --rpm-rpmbuild-define "_build_id_links none" \
    -C "$root" usr
