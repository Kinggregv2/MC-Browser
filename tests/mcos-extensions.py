#!/usr/bin/python3
"""Tries a finished build: does it take extensions signed by MCOS, and only those (besides Mozilla's)?

  tests/mcos-extensions.py mcbrowser-*.tar.xz path/to/MCOS-store/extension-kit/sign.py

First the build as it is, then a copy that trusts a throwaway root certificate made here.
Needs openssl; runs without a screen."""

import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 2829
AM = 'const {AddonManager}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");'


class Browser:
    def __init__(self, folder, home):
        profile = os.path.join(home, "profile")
        os.makedirs(profile)
        with open(os.path.join(profile, "user.js"), "w") as f:
            f.write(f'user_pref("marionette.port",{PORT});')
        env = {k: v for k, v in os.environ.items() if not k.startswith("XDG")}
        env.update(HOME=home, MOZ_HEADLESS="1", MOZ_REMOTE_ALLOW_SYSTEM_ACCESS="1")
        with open(os.path.join(home, "log"), "w") as log:
            self.process = subprocess.Popen([os.path.join(folder, "mcbrowser"), "--marionette", "--no-remote",
                                             "--profile", profile], env=env, stdout=log, stderr=log)
        for _ in range(120):
            try:
                self.socket = socket.create_connection(("127.0.0.1", PORT), timeout=60)
                break
            except OSError:
                time.sleep(0.5)
        else:
            raise SystemExit("the browser didn't start")
        self.number = 0
        self.answer()
        self.ask("WebDriver:NewSession", {})
        self.ask("Marionette:SetContext", {"value": "chrome"})

    def answer(self):
        size = b""
        while not size.endswith(b":"):
            byte = self.socket.recv(1)
            if not byte:
                raise EOFError
            size += byte
        data = b""
        while len(data) < int(size[:-1]):
            data += self.socket.recv(int(size[:-1]) - len(data))
        return json.loads(data)

    def ask(self, name, options):
        self.number += 1
        data = json.dumps([0, self.number, name, options]).encode()
        self.socket.sendall(b"%d:%s" % (len(data), data))
        _, _, error, result = self.answer()
        if error:
            raise RuntimeError(error["message"])
        return result

    def run(self, code):
        return self.ask("WebDriver:ExecuteAsyncScript", {
            "script": "let done=arguments[arguments.length-1];(async()=>{" + code + "})().then(done,e=>done('ERROR '+e))",
            "args": [], "sandbox": "system", "newSandbox": True})["value"]

    def install(self, path):
        """The error it's refused with, or 0."""
        return self.run(AM + 'const f=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);'
                        f"f.initWithPath({json.dumps(path)});"
                        'const i=await AddonManager.getInstallForFile(f,"application/x-xpinstall");'
                        "if(!i.error)await i.install();return i.error")

    def addon(self, name):
        return self.run(AM + f"const a=await AddonManager.getAddonByID({json.dumps(name)});"
                        "return a&&{version:a.version,active:a.isActive,signed:a.signedState,privileged:a.isPrivileged}")

    def close(self):
        self.process.terminate()
        self.process.wait(60)


def openssl(*args):
    subprocess.run(["openssl", *args], check=True, capture_output=True)


def make_key(name, usage="codeSigning", root=None):
    """NAME-root.crt, and NAME.p12 issued by it (or by another root)."""
    root = root or name
    if root == name:
        openssl("req", "-x509", "-newkey", "rsa:4096", "-nodes", "-sha256", "-subj", f"/CN={name} root",
                "-keyout", f"{name}-root.key", "-out", f"{name}-root.crt")
    openssl("req", "-newkey", "rsa:3072", "-nodes", "-subj", f"/CN={name}", "-keyout", f"{name}.key", "-out", f"{name}.csr")
    with open("extensions.cnf", "w") as f:
        f.write(f"basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage={usage}\n")
    openssl("x509", "-req", "-sha256", "-in", f"{name}.csr", "-CA", f"{root}-root.crt", "-CAkey", f"{root}-root.key",
            "-set_serial", str(time.time_ns()), "-extfile", "extensions.cnf", "-out", f"{name}.crt")
    openssl("pkcs12", "-export", "-inkey", f"{name}.key", "-in", f"{name}.crt", "-passout", "pass:", "-out", f"{name}.p12")


def make_xpi(path, version):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps({
            "manifest_version": 2, "name": "Test", "version": version, "description": "x" * 200,
            "browser_specific_settings": {"gecko": {"id": "test@mcos"}}}))


def expect(what, got, want):
    print("ok " if got == want else "BAD", what, got, flush=True)
    if got != want:
        expect.bad = True


expect.bad = False


def main():
    tarball, sign = map(os.path.abspath, sys.argv[1:3])
    os.chdir(tempfile.mkdtemp())
    subprocess.run(["tar", "xf", tarball], check=True)
    make_key("ours")
    make_key("other")
    make_key("website", "serverAuth", root="ours")
    make_xpi("unsigned.xpi", "1.0")
    make_xpi("unsigned2.xpi", "2.0")
    for source, out, key in (("unsigned", "good", "ours"), ("unsigned2", "good2", "ours"),
                             ("unsigned", "other", "other"), ("unsigned", "website", "website")):
        with open(f"{key}.p12", "rb") as f:
            env = dict(os.environ, MCOS_SIGNING_KEY=base64.b64encode(f.read()).decode())
        subprocess.run([sys.executable, sign, f"{source}.xpi", f"{out}.xpi"], check=True, env=env)
    with open("good.xpi", "rb") as f:
        data = bytearray(f.read())
    data[70] ^= 1
    with open("changed.xpi", "wb") as f:
        f.write(data)
    shutil.copy("good.xpi", "added.xpi")
    with zipfile.ZipFile("added.xpi", "a") as z:
        z.writestr("more.js", "1")
    refused = ["unsigned", "other", "website", "changed", "added"]

    print("== the build as it is")
    b = Browser("mcbrowser", os.path.abspath("home1"))
    try:
        expect("the Store's part is built in", (b.addon("store@mcbrowser") or {}).get("active"), True)
        for name in refused + ["good"]:  # ("good" is signed with a root this build doesn't know)
            expect(f"refuses {name}", b.install(os.path.abspath(name + ".xpi")) < 0, True)
    finally:
        b.close()

    print("== with the throwaway root certificate")
    module = subprocess.run([os.path.join(HERE, "..", "mcos-signing", "root-module.sh"), "ours-root.crt"],
                            check=True, capture_output=True).stdout
    with zipfile.ZipFile("mcbrowser/omni.ja") as old, zipfile.ZipFile("omni.ja", "w") as new:
        for entry in old.namelist():
            new.writestr(entry, module if entry == "modules/addons/McosRoot.sys.mjs" else old.read(entry))
    os.replace("omni.ja", "mcbrowser/omni.ja")
    home = os.path.abspath("home2")
    folder = os.path.join(home, ".local/share/mcos-store/browser-extensions")
    b = Browser("mcbrowser", home)
    try:
        for name in refused:
            expect(f"refuses {name}", b.install(os.path.abspath(name + ".xpi")) < 0, True)
        expect("takes good", b.install(os.path.abspath("good.xpi")), 0)
        expect("which is", b.addon("test@mcos"), {"version": "1.0", "active": True, "signed": 2, "privileged": False})
        os.makedirs(folder)
        target = os.path.join(folder, "test@mcos.xpi")
        for name, version in (("good2", "2.0"), ("other", "2.0")):
            shutil.copy(name + ".xpi", target + ".part")
            os.replace(target + ".part", target)
            time.sleep(8)
            expect(f"from the Store: {name}", b.addon("test@mcos")["version"], version)
        with open(os.path.join(folder, "status.json")) as f:
            expect("tells the Store", json.load(f)["test@mcos"]["state"], "refused")
        os.remove(target)
        time.sleep(8)
        expect("removed in the Store", b.addon("test@mcos"), None)
    finally:
        b.close()
    sys.exit(1 if expect.bad else 0)


if __name__ == "__main__":
    main()
