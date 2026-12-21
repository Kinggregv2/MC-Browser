#!/bin/sh
# Turn the Linux tarball from `make package` into .rpm (Fedora), .deb (Debian/Ubuntu)
# and .pkg.tar.zst (Arch) packages. Needs fpm (gem install fpm); rpm needs rpmbuild.
# Usage: packaging/linux/build-packages.sh <mcbrowser-*.tar.xz> <version> <release> [rpm deb pacman]
set -eu

tarball=$1
version=$2
release=$3
shift 3
types=${*:-rpm deb pacman}
# the processor it's for, from the tarball's name
case $tarball in
    *linux-aarch64*) arch=aarch64 deb_arch=arm64 ;;
    *) arch=x86_64 deb_arch=amd64 ;;
esac
here=$(cd "$(dirname "$0")" && pwd)

# fpm from `gem install --user-install fpm` is often not on PATH
if ! command -v fpm >/dev/null 2>&1 && command -v ruby >/dev/null 2>&1; then
    PATH="$(ruby -e 'print Gem.user_dir')/bin:$(ruby -e 'print Gem.bindir'):$PATH"
fi
if ! command -v fpm >/dev/null 2>&1; then
    echo "fpm not found. Install it: gem install --user-install fpm" >&2
    exit 1
fi
branding="$here/../../themes/browser/branding/mcbrowser"

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

mkdir -p "$root/opt" "$root/usr/bin" "$root/usr/share/applications"
tar -xf "$tarball" -C "$root/opt"
ln -s /opt/mcbrowser/mcbrowser "$root/usr/bin/mcbrowser"
install -m644 "$here/mcbrowser.desktop" "$root/usr/share/applications/mcbrowser.desktop"
for n in 16 22 24 32 48 64 128 256; do
    install -Dm644 "$branding/default$n.png" "$root/usr/share/icons/hicolor/${n}x${n}/apps/mcbrowser.png"
done

common="-s dir -n mcbrowser -v $version --iteration $release -a $arch
    --license MPL-2.0 --url https://github.com/Kinggregv2/MC-Browser
    --maintainer Kinggregv2 -d tor"
desc="MC-Browser: LibreWolf-based web browser that keeps history and cookies, with uBlock Origin and SponsorBlock; private windows go through Tor"

for t in $types; do
    case $t in
        rpm)
            fpm $common -t rpm --description "$desc" -d gtk3 -d alsa-lib \
                --rpm-rpmbuild-define "_build_id_links none" -C "$root" opt usr ;;
        deb)
            fpm $common -t deb -a $deb_arch --description "$desc" \
                -d "libgtk-3-0t64 | libgtk-3-0" -d "libasound2t64 | libasound2" \
                -C "$root" opt usr ;;
        pacman)
            fpm $common -t pacman --description "$desc" -d gtk3 -d alsa-lib \
                --pacman-compression zstd -C "$root" opt usr ;;
        *) echo "unknown package type: $t" >&2; exit 1 ;;
    esac
done
