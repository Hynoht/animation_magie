"""Petit serveur local. Sans cache : une mise à jour est visible dès le rechargement."""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        # comme en ligne : aucun envoi vers un autre site (télémétrie de MediaPipe comprise)
        self.send_header("Content-Security-Policy", "connect-src 'self'")
        super().end_headers()

    def log_message(self, *args):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
try:
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=Path(__file__).parent))
except OSError:
    sys.exit(f"Le port {port} est déjà pris : ferme l'ancien serveur (Ctrl+C) ou lance ./start.sh {port + 1}")
print(f"Ouvre http://localhost:{port} dans Chrome, Edge ou Firefox. Ctrl+C pour arrêter.", flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
