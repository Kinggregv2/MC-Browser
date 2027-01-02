#!/usr/bin/python3
"""Tries a finished build: does protected video (Widevine, as on Netflix) play, once the site is allowed?

  xvfb-run -a tests/protected-video.py mcbrowser-*.tar.xz

Plays Google's public Widevine test film with a new profile, so it also covers downloading Widevine.
Needs the internet, a screen (xvfb will do) and FFmpeg's libraries for the sound."""

import functools
import http.server
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time

PORT = 2830
PAGE = """<!doctype html><title>test</title><video id=v muted autoplay></video>
<script src="https://cdn.jsdelivr.net/npm/shaka-player@4.11.2/dist/shaka-player.compiled.js"></script>
<script>
window.state = "starting";
(async () => {
  shaka.polyfill.installAll();
  const player = new shaka.Player();
  await player.attach(v);
  player.configure({drm: {servers: {"com.widevine.alpha": "https://cwip-shaka-proxy.appspot.com/no_auth"}}});
  await player.load("https://storage.googleapis.com/shaka-demo-assets/angel-one-widevine/dash.mpd");
  await v.play();
  window.state = "playing";
})().catch(e => window.state = "failed: " + (e.code || "") + " " + (e.message || e));
</script>"""
ASK = """navigator.requestMediaKeySystemAccess("com.widevine.alpha", [{initDataTypes: ["cenc"],
  videoCapabilities: [{contentType: 'video/mp4; codecs="avc1.42E01E"'}]}]).then(() => "yes", e => e.name)"""


class Browser:
    def __init__(self, folder, home):
        profile = os.path.join(home, "profile")
        os.makedirs(profile)
        with open(os.path.join(profile, "user.js"), "w") as f:
            f.write(f'user_pref("marionette.port",{PORT});')
        env = {k: v for k, v in os.environ.items() if not k.startswith("XDG")}
        env.update(HOME=home, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS="1")
        with open(os.path.join(home, "log"), "w") as log:
            self.process = subprocess.Popen([os.path.join(folder, "mcbrowser"), "--marionette", "--no-remote",
                                             "--profile", profile], env=env, stdout=log, stderr=log)
        for _ in range(120):
            try:
                self.socket = socket.create_connection(("127.0.0.1", PORT), timeout=90)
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
        """Runs it in the browser itself; `win` is the newest window."""
        return self.ask("WebDriver:ExecuteAsyncScript", {
            "script": "let done=arguments[arguments.length-1];(async()=>{"
                      'const win=Services.wm.getMostRecentWindow("navigator:browser");' + code +
                      "})().then(done,e=>done('ERROR '+e))",
            "args": [], "sandbox": "system", "newSandbox": True})["value"]

    def open(self, url):
        self.run(f"win.gBrowser.selectedBrowser.fixupAndLoadURIString({json.dumps(url)},"
                 "{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()})")

    def page(self, code):
        """What the code gives in the web page."""
        script = ("(async()=>{let r;try{r=await content.wrappedJSObject.eval(%s)}catch(e){r='ERROR '+e}"
                  "sendAsyncMessage('mcos-test',r)})()" % json.dumps(code))
        return self.run("const mm=win.gBrowser.selectedBrowser.messageManager;return new Promise(r=>{"
                        "const got=m=>{mm.removeMessageListener('mcos-test',got);r(m.data)};"
                        "mm.addMessageListener('mcos-test',got);"
                        f"mm.loadFrameScript('data:,'+encodeURIComponent({json.dumps(script)}),false)}})")

    def question(self):
        """The question whether the site may play protected video, if it's being asked."""
        return self.run('const n=win.PopupNotifications.getNotification("media-key-system-access");'
                        "return n&&{site:n.options.name,remember:!!(n.options.checkbox&&n.options.checkbox.checked)}")

    def press(self, button):
        return self.run("for(let i=0;i<50;i++){const b=win.document.querySelector("
                        "'#notification-popup popupnotification[popupid=\"media-key-system-access\"]')"
                        f"?.{button};if(b){{await new Promise(r=>win.setTimeout(r,1500));b.click();return true}}"
                        "await new Promise(r=>win.setTimeout(r,200))}return false")

    def close(self):
        self.process.terminate()
        self.process.wait(60)


def wait(what, seconds=90):
    end = time.time() + seconds
    while time.time() < end:
        if got := what():
            return got
        time.sleep(1)
    return None


def expect(what, good, got=""):
    print("ok " if good else "BAD", what, got, flush=True)
    if not good:
        expect.bad = True


expect.bad = False


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    tarball = os.path.abspath(sys.argv[1])
    work = tempfile.mkdtemp()
    subprocess.run(["tar", "xf", tarball, "-C", work], check=True)
    os.makedirs(os.path.join(work, "site"))
    with open(os.path.join(work, "site", "index.html"), "w") as f:
        f.write(PAGE)
    with open(os.path.join(work, "site", "empty.html"), "w") as f:
        f.write("<!doctype html><title>empty</title>")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(
        Quiet, directory=os.path.join(work, "site")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    film = f"http://localhost:{server.server_port}/"

    b = Browser(os.path.join(work, "mcbrowser"), os.path.join(work, "home"))

    def plays():
        at = b.page("document.querySelector('video').currentTime")
        return at > 3 if isinstance(at, (int, float)) else print("   ", at)

    try:
        start = time.time()
        b.open(film)
        asked = wait(b.question)
        expect("asks whether the site may play it", bool(asked), asked)
        expect("and remembers the answer", bool(asked) and asked["remember"])
        print("   Widevine:", b.run('return Services.prefs.getStringPref("media.gmp-widevinecdm.version","")'),
              f"after {time.time() - start:.0f} s")
        expect("Allow can be pressed", b.press("button"))
        playing = wait(plays)
        expect("the protected film plays", bool(playing), b.page(
            "state+' at '+v.currentTime+' s, '+v.videoWidth+'x'+v.videoHeight+', protected: '+!!v.mediaKeys"))
        b.open(film)
        time.sleep(3)
        playing = wait(plays)
        expect("the next time it plays without asking", bool(playing) and not b.question())

        b.open(film.replace("localhost", "127.0.0.1") + "empty.html")
        time.sleep(2)
        b.page("window.answer=null;" + ASK + ".then(a=>{window.answer=a});0")
        expect("another site has to ask too", bool(wait(b.question, 20)))
        b.press("secondaryButton")
        expect("and can be refused", wait(lambda: b.page("window.answer"), 20) == "NotSupportedError")

        b.run('win.OpenBrowserWindow({private:true});await new Promise(r=>win.setTimeout(r,4000))')
        b.open(film + "empty.html")
        time.sleep(4)
        expect("a private window is open", b.run(
            'return ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs")'
            ".PrivateBrowsingUtils.isWindowPrivate(win)") is True and b.page("document.title") == "empty")
        expect("it never plays there", b.page(ASK) == "NotSupportedError")
        expect("nor asks or offers it", not b.question() and b.run(
            "return win.gBrowser.getNotificationBox().allNotifications.length") == 0)
    finally:
        b.close()
    sys.exit(1 if expect.bad else 0)


if __name__ == "__main__":
    main()
