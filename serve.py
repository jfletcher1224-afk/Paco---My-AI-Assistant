"""Serves Paco's folder at http://localhost:8000 and opens it in your browser.

Two things this does that plain "python -m http.server" doesn't:
- it tells the browser never to cache the files, so updates show up right away
- it stops with a clear message if another copy is already running on port 8000
  (which usually means an OLD copy of Paco is still open in another window)
"""
import http.server
import os
import sys
import threading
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


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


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
