# MC-Browser

A modified [LibreWolf](https://codeberg.org/librewolf/source) (based on LibreWolf source commit `54e3fe82`, Firefox 162.0).

Changes from LibreWolf:

- **Keeps browsing history and cookies** between restarts (`settings/librewolf.cfg`: sanitize-on-shutdown off, cookies/site data not cleared, session cookies kept). Private (incognito) windows still keep nothing.
- **Ships three extensions** (`settings/distribution/policies.json`): uBlock Origin (also in private windows), SponsorBlock for YouTube (normal windows only, so it can't link the videos you watch in private windows to your real IP), and YouTube NonStop (MIT, auto-clicks "Video paused. Continue watching?"; also in private windows, since it makes no network requests of its own).
- **Private windows go through Tor** (`extensions/mctor/`, built into the browser): when the browser opens it starts its own Tor in the background (from the `tor` package; data in `<profile>/tor`, SOCKS on `127.0.0.1:9155`), and stops it when the browser closes. Every request from a private window, DNS included, goes through it, with a separate Tor circuit per site; WebRTC in private windows stays inside Tor too. If that Tor isn't available it uses a system Tor service on 9050 instead; if neither works, private pages don't load at all (never a direct connection) and a notification says why. The Linux packages depend on `tor`. On Windows, put `tor.exe` in a `tor` folder next to `mcbrowser.exe` (from the Tor Expert Bundle). This hides your IP; it doesn't make you as anonymous as Tor Browser does.
- **Takes extensions signed by MCOS**, as well as ones signed by Mozilla (`mcos-signing/`, `patches/mcos-signatures.patch`). Unsigned, changed or otherwise signed ones are still refused. The MCOS root certificate is built in from `mcos-signing/mcos-signing-root.crt` (the public half, the same file as `data/mcos-signing-root.crt` in MCOS-store); without that file only Mozilla's signatures count. Extensions are signed with [extension-kit](https://github.com/Kinggregv2/MCOS-store/tree/main/extension-kit).
- **Installs extensions from the MCOS Store** (`extensions/mcstore/`, built into the browser): what the Store puts in `~/.local/share/mcos-store/browser-extensions/` is installed within seconds, without questions, if it has an MCOS signature. Removing it in the Store or in the browser removes it in both.
- **Renamed to MC-Browser**: app name `mcbrowser`, display name "MC-Browser", own profile folder (`~/.mcbrowser`, `%APPDATA%\MC-Browser`), so it doesn't clash with a real LibreWolf install.

## Icons

Master icon: `branding-src/icon-1024.png`. All square app icons in `themes/browser/branding/mcbrowser/` are generated from it.

Private-browsing icon: `branding-src/icon-private-1024.png`. Wordmark: `branding-src/wordmark.svg`.

Still LibreWolf art (TODO): file-type icons (`file*.svg`, `document*.ico`, `document.icns`, `msix/Assets/Document44x44.png`), `newtab.ico`, `newwindow.ico`, `msix/Assets/Wide310x150Logo.scale-200.png`, installer images (`wiz*.bmp`, `bgstub*.jpg`, `background.png`) and `patches/pref-pane/category-librewolf.svg`.

## Install

Download from Releases (or from the latest "Build" run under Actions → Artifacts):

| System | File | Install |
|---|---|---|
| Fedora | `mcbrowser-*.x86_64.rpm` (ARM: `aarch64`) | `sudo dnf install ./mcbrowser-*.rpm` (Atomic: `rpm-ostree install ./mcbrowser-*.rpm`) |
| Debian / Ubuntu / Mint | `mcbrowser_*_amd64.deb` (ARM: `arm64`) | `sudo apt install ./mcbrowser_*.deb` |
| Arch / CachyOS | `mcbrowser-*.pkg.tar.zst` | `sudo pacman -U mcbrowser-*.pkg.tar.zst` |
| Any Linux | `mcbrowser-*.linux-x86_64.tar.xz` (ARM: `linux-aarch64`) | unpack, run `mcbrowser/mcbrowser` |
| Windows | `*.installer.exe` or `*.win64.zip` | run the installer |

## Build

**GitHub:** Actions → "Build (Linux packages + Windows)" → Run workflow. Builds only run when started by hand (a Windows build takes about 3 hours); download the files from the run and upload them to the release yourself.

**Your own Linux PC** (16 GB RAM, 40 GB disk):

    make bootstrap && make build && make package
    make packages        # rpm + deb + pacman, needs fpm (gem install fpm) and rpmbuild

License: MPL-2.0, as LibreWolf.

---

<div align="center">

![Librewolf Logo](./patches/pref-pane/category-librewolf.svg)

# LibreWolf

This repository contains all the patches and theming that make up LibreWolf,
as well as the LibreWolf preferences (in [settings/](./settings)) and the
scripts and Makefile to build LibreWolf.

</div>

## Infra

### Overview

```mermaid
graph LR
    FFSRC(Firefox Source)

    FFSRC--Tarball--->Source

    subgraph LibreWolf/
    Website(Website<br><br>- Documentation<br>- FAQ)
    subgraph Browser/
        Source(Source<br><br>- Patches<br>- Theming<br>- Settings<br>- Weblate<br>- Build scripts)
        bsys6(bsys6<br><br>New Docker building<br>repository)
        AppImage
        ArchGentoo["Arch / Gentoo"]
    end
    end
    Website-->librewolf.net
    Source--"Source tarball"-->bsys6
    AppImage--".appimage"-->librewolf.net
    bsys6--"Windows setup.exe"--->librewolf.net
    bsys6--"Windows portable.zip"--->librewolf.net
    bsys6--"Windows .msix"--->MS("Microsoft Store")
    bsys6--"Windows .nupkg"--->Chocolatey
    bsys6--"Linux binary tarball"--->Flathub
    bsys6--"Linux binary tarball"--> AppImage
    bsys6--"Linux .deb"--->repo.librewolf.net
    bsys6--"Linux .rpm"--->repo.librewolf.net
    bsys6--"Linux binary tarball<br>for 'librewolf-bin'"--> ArchGentoo
    Source--"Source tarball<br>for 'librewolf'"-->ArchGentoo
    ArchGentoo-->AUR_Overlay["AUR / Overlay"]
```

### Packages

These are the locations where people have their repositories and build artifacts.

Active:

- [Arch](https://archlinux.org/packages/extra/x86_64/librewolf/) - Arch Linux package
- [BSYS6](https://librewolf.dev/librewolf/bsys6) - Linux Mint, Fedora,
  Ubuntu, MacOS, portable and setup for Windows
- [Gentoo](https://codeberg.org/librewolf/gentoo) - Gentoo GNU/Linux package

Downstream:

- [Alpine Linux](https://pkgs.alpinelinux.org/packages?name=librewolf&arch=)

### Forks

Previous:

- [CachyOS Browser](https://github.com/cachyos/cachyos-browser-settings)
- [FireDragon Browser](https://github.com/dr460nf1r3/firedragon-browser)

## Build

There are two ways to build LibreWolf.
You can either use the source tarball
or compile directly with this repository.

### Build: Tarball

1. Let's **[download the latest tarball](https://librewolf.dev/librewolf/source/releases)**.
   This tarball is the latest produced by the [CI](https://librewolf.dev/librewolf/source/actions?workflow=source-release.yaml).
   You can also check the `sha256sum` of the tarball there:

   ```bash
   tar xf <tarball>
   cd <folder>
   ```

2. Then, you have to bootstrap your system to be able to build LibreWolf.
   You only have to do this one time.
   It is done by running the following command:

   ```bash
   ./mach --no-interactive bootstrap --application-choice=browser
   ```

3. Build LibreWolf and then package or run it with the following commands:

   ```bash
   ./mach build && ./mach package
   # or
   ./mach build && ./mach run
   ```

   > [!NOTE]
   >
   > To get all parameters of `./mach`, use:
   >
   > ```bash
   > ./mach configure -- --help | less
   > ```

### Build: Repository

1. Clone this repository with Git:

   ```bash
   git clone --recursive git@librewolf.dev:librewolf/source.git librewolf-source --depth=1 && cd librewolf-source
   ```

2. Build LibreWolf source code,
   also you have to bootstrap your system to be able to build LibreWolf.
   You only have to do this one time.

   ```bash
   make dir && make bootstrap
   ```

3. Package LibreWolf or run it with the following commands:

   ```bash
   make build && make package
   # or
   make build && make run
   ```

## Translations

We use Weblate to localize all LibreWolf-specific strings.
You can help us by translating LibreWolf into your language at
<https://translate.codeberg.org/engage/librewolf>.
Here is the current translation status:

<a href="https://translate.codeberg.org/engage/librewolf/">
  <img src="https://translate.codeberg.org/widget/librewolf/multi-auto.svg" alt="Translation status"/>
</a>

## Development

### Development: Creating a patch

The easiest way to make patches is to go to the LibreWolf source folder:

```bash
cd librewolf-$(cat version)
git init
git add <path_to_file_you_changed>
git commit -am initial-commit
git diff > ../mypatch.patch
```

We have Gitter / Matrix rooms,
and on the website we have links to the various issue trackers.

### Development: Existing patches

The easiest way to make patches is to go to the LibreWolf source folder:

```bash
make fetch
./scripts/git-patchtree.sh patches/sed-patches/disable-pocket.patch
```

Now change the source tree the way you want,
keeping in mind to `git add` new files.
When done, you can create the new patch with:

```bash
cd firefox-<version>
git diff 4b825dc642cb6eb9a060e54bf8d69288fbee4904 HEAD > ../my-patch-name.patch
```

This ID is the hash value of the first commit, which is called `initial`.
Don't forget to commit changes before doing this diff,
or the patch will be incomplete.

### Development: Creating a patch for problems in Mozilla's [Bugzilla](https://bugzilla.mozilla.org)

Well, first of all:

- [Create an account](https://bugzilla.mozilla.org/createaccount.cgi).
- Handy link: [Bugs Filed Today](https://bugzilla.mozilla.org/buglist.cgi?cmdtype=dorem&remaction=run&namedcmd=Bugs%20Filed%20Today&sharer_id=1&list_id=15939480).
- The essential: [Firefox Source Tree Documentation](https://firefox-source-docs.mozilla.org/).

Now that you have a patch in LibreWolf, that's not enough to upload to Mozilla.
See, Mozilla only accepts patches against Nightly.
So here is how to do that:

1. If you have not done so already,
   create the `mozilla-unified` folder and build Firefox with it:

   ```bash
   hg clone https://hg.mozilla.org/mozilla-unified && cd mozilla-unified
   hg update
   MOZBUILD_STATE_PATH=$HOME/.mozbuild ./mach --no-interactive bootstrap --application-choice=browser
   ./mach build
   ./mach run
   ```

2. If you skipped the previous step, you could ensure that you're up to date with:

   ```bash
   cd mozilla-unified
   hg pull && hg update
   ```

3. Now you can apply your patch to Nightly:

   ```bash
   patch -p1 -i ../mypatch.patch
   ```

4. Now, let Mercurial create the patch:

   ```bash
   hg diff > ../my-nightly-patch.patch
   ```

5. After this, it can be uploaded to Bugzilla.

#### Development: Contributing

Time to start hacking! You should join us on [Matrix](https://chat.mozilla.org),
say hello in the [Introduction channel](https://chat.mozilla.org/#/room/#introduction:mozilla.org),
and [find a bug to start working on](https://codetribute.mozilla.org).
See the [Firefox Contributors' Quick Reference](https://firefox-source-docs.mozilla.org/contributing/contribution_quickref.html#firefox-contributors-quick-reference)
to learn how to test your changes,
send patches to Mozilla,
update your source code locally, and more.

## MacOS and Windows

We understand, life isn't always fair 😺.
The same steps as above apply you will just have to walk through
the beginning part of the guides for:

- [MacOS](https://firefox-source-docs.mozilla.org/setup/macos_build.html):
  The cross-compiled Mac `.dmg` files are somewhat new.
  They should work, perhaps with the exception of the `make setup-wasi` step.
- [Windows](https://firefox-source-docs.mozilla.org/setup/windows_build.html):
  Building on Windows is not very well tested.

Help with testing these targets is always welcome.
