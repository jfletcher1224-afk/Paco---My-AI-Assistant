"""Serves Paco's folder at http://localhost:8000 and opens it in your browser.

Two things this does that plain "python -m http.server" doesn't:
- it tells the browser never to cache the files, so updates show up right away
- it stops with a clear message if another copy is already running on port 8000
  (which usually means an OLD copy of Paco is still open in another window)

It also hands the page the pictures Hermes makes. Hermes saves some of them as
files on this computer, which a web page can't open by itself. The page asks
for them at /hermes-media?path=..., and this only ever answers for picture
files (png, jpg, gif, webp) inside the "cache" folder of your Hermes folder.
"""
import http.server
import os
import sys
import threading
import urllib.parse
import webbrowser

PORT = 8000

# When started at login with pythonw there is no console: print() and input()
# would crash, so quietly swallow output and skip the "press Enter" pause.
HAS_CONSOLE = sys.stdout is not None and sys.stdin is not None
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w")
NO_BROWSER = "--no-browser" in sys.argv

os.chdir(os.path.dirname(os.path.abspath(__file__)))


PICTURE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
}
MAX_PICTURE_BYTES = 25 * 1024 * 1024


def hermes_home():
    """Where Hermes keeps its files (the same rule Hermes itself uses)."""
    configured = os.environ.get("HERMES_HOME", "").strip()
    if configured:
        return os.path.expanduser(os.path.expandvars(configured))
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA", "").strip() or os.path.join(os.path.expanduser("~"), "AppData", "Local")
        return os.path.join(base, "hermes")
    return os.path.join(os.path.expanduser("~"), ".hermes")


def allowed_picture(requested):
    """The real path of a picture the page may have, or None."""
    if not requested or "\x00" in requested:
        return None
    ext = os.path.splitext(requested)[1].lower()
    if ext not in PICTURE_TYPES:
        return None
    try:
        real = os.path.realpath(os.path.expanduser(requested))  # follows links, so they can't point outside
        cache = os.path.realpath(os.path.join(hermes_home(), "cache"))
        inside = os.path.commonpath([os.path.normcase(real), os.path.normcase(cache)]) == os.path.normcase(cache)
        if not inside or not os.path.isfile(real) or os.path.getsize(real) > MAX_PICTURE_BYTES:
            return None
    except (OSError, ValueError):  # ValueError: different drives on Windows
        return None
    return real


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parts = urllib.parse.urlsplit(self.path)
        if parts.path == "/hermes-media":
            return self.send_picture(urllib.parse.parse_qs(parts.query).get("path", [""])[0])
        return super().do_GET()

    def send_picture(self, requested):
        # Only answer to this computer's own name for itself. Otherwise a web
        # page on the internet could point its own address at 127.0.0.1 and ask.
        host = self.headers.get("Host", "").rsplit(":", 1)[0].strip("[]").lower()
        if host not in ("localhost", "127.0.0.1"):
            return self.send_error(403, "Not allowed")
        real = allowed_picture(requested)
        if real is None:
            return self.send_error(404, "No such picture in the Hermes cache folder")
        try:
            with open(real, "rb") as f:
                data = f.read()
        except OSError:
            return self.send_error(404, "Could not read that picture")
        self.send_response(200)
        self.send_header("Content-Type", PICTURE_TYPES[os.path.splitext(real)[1].lower()])
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)


try:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
except OSError:
    print()
    print(f"Port {PORT} is already in use.")
    print("That is almost certainly an OLD copy of Paco still running in another")
    print("window, which is why you keep seeing the old version.")
    print("Close that other window (or press Ctrl+C in it), then start this again.")
    print()
    if HAS_CONSOLE:
        input("Press Enter to close this window.")
    sys.exit(2)

print(f"Paco is running from: {os.getcwd()}")
print(f"Open http://localhost:{PORT}   (press Ctrl+C here to stop)")
if not NO_BROWSER:
    threading.Timer(0.8, lambda: webbrowser.open(f"http://localhost:{PORT}")).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
