# -*- coding: utf-8 -*-
"""
Serveur local pour Devis CECB
- Sert les fichiers statiques (HTML, CSS, JS)
- Proxy pour l'API Bexio (evite les problemes CORS)
- Lit le token depuis .env

Usage: python server.py
       -> http://localhost:8080
"""

import os
import json
import http.server
import socketserver
import urllib.request
import urllib.error
from pathlib import Path

PORT = int(os.environ.get("PORT", 8081))
BEXIO_BASE = "https://api.bexio.com"

# --- Lire .env ---
def load_env():
    env = {}
    env_path = Path(__file__).parent / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                key, _, value = line.partition("=")
                env[key.strip()] = value.strip()
    return env

ENV = load_env()
BEXIO_TOKEN = ENV.get("BEXIO_TOKEN", "")
GOOGLE_MAPS_API_KEY = ENV.get("GOOGLE_MAPS_API_KEY", "")


class DevisHandler(http.server.SimpleHTTPRequestHandler):
    """Gestionnaire HTTP: fichiers statiques + proxy Bexio"""

    def end_headers(self):
        # Empeche la mise en cache des fichiers statiques (HTML/CSS/JS) cote navigateur
        # -> la derniere version est toujours servie sans rechargement force.
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self):
        if self.path == "/api/health":
            self._health_check()
        elif self.path.startswith("/api/distance"):
            self._proxy_distance()
        elif self.path.startswith("/api/bexio/"):
            self._proxy_bexio("GET")
        else:
            super().do_GET()

    def _health_check(self):
        msg = json.dumps({"status": "ok", "bexio_token": bool(BEXIO_TOKEN), "google_maps": bool(GOOGLE_MAPS_API_KEY)}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(msg))
        self.end_headers()
        self.wfile.write(msg)

    def _proxy_distance(self):
        """Proxy pour Google Maps Distance Matrix API — protege la cle API"""
        if not GOOGLE_MAPS_API_KEY:
            self._json_response(500, {"error": "GOOGLE_MAPS_API_KEY manquant dans .env"})
            return

        # Extraire les parametres de la query string
        from urllib.parse import urlparse, parse_qs
        parsed = urlparse(self.path)
        params = parse_qs(parsed.query)

        origins = params.get("origins", [""])[0]
        destinations = params.get("destinations", [""])[0]

        if not origins or not destinations:
            self._json_response(400, {"error": "Parametres 'origins' et 'destinations' requis"})
            return

        # Appel Google Maps Distance Matrix
        from urllib.parse import urlencode
        gm_params = urlencode({
            "origins": origins,
            "destinations": destinations,
            "mode": "driving",
            "key": GOOGLE_MAPS_API_KEY
        })
        gm_url = f"https://maps.googleapis.com/maps/api/distancematrix/json?{gm_params}"

        try:
            req = urllib.request.Request(gm_url)
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read())

            if data.get("status") != "OK":
                self._json_response(502, {"error": f"Google Maps API: {data.get('status')}", "detail": data.get('error_message', '')})
                return

            rows = data.get("rows", [])
            if not rows or not rows[0].get("elements"):
                self._json_response(502, {"error": "Aucune donnee de distance"})
                return

            element = rows[0]["elements"][0]
            if element.get("status") != "OK":
                self._json_response(502, {"error": f"Distance non calculable: {element.get('status')}"})
                return

            distance_m = element.get("distance", {}).get("value", 0)
            distance_km = round(distance_m / 1000, 2)
            duration_text = element.get("duration", {}).get("text", "")

            self._json_response(200, {"distance_km": distance_km, "duration": duration_text})

        except Exception as e:
            self._json_response(502, {"error": str(e)})

    def _json_response(self, status, data):
        """Envoie une reponse JSON"""
        msg = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(msg))
        self.end_headers()
        self.wfile.write(msg)

    def do_POST(self):
        if self.path.startswith("/api/bexio/"):
            self._proxy_bexio("POST")
        else:
            self.send_error(404)

    def do_PUT(self):
        if self.path.startswith("/api/bexio/"):
            self._proxy_bexio("PUT")
        else:
            self.send_error(404)

    def do_PATCH(self):
        if self.path.startswith("/api/bexio/"):
            self._proxy_bexio("PATCH")
        else:
            self.send_error(404)

    def do_DELETE(self):
        if self.path.startswith("/api/bexio/"):
            self._proxy_bexio("DELETE")
        else:
            self.send_error(404)

    def _proxy_bexio(self, method):
        """Relaie la requete vers l'API Bexio avec le token Bearer"""
        if not BEXIO_TOKEN:
            self.send_error(500, "Token Bexio manquant dans .env")
            return

        # /api/bexio/2.0/contact -> https://api.bexio.com/2.0/contact
        endpoint = self.path[len("/api/bexio"):]
        url = BEXIO_BASE + endpoint

        # Lire le body si present
        body = None
        content_length = int(self.headers.get("Content-Length", 0))
        if content_length > 0:
            body = self.rfile.read(content_length)

        # Construire la requete
        headers = {
            "Authorization": f"Bearer {BEXIO_TOKEN}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

        try:
            req = urllib.request.Request(url, data=body, headers=headers, method=method)
            with urllib.request.urlopen(req) as resp:
                resp_body = resp.read()
                self.send_response(resp.status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", len(resp_body))
                self.end_headers()
                self.wfile.write(resp_body)
        except urllib.error.HTTPError as e:
            error_body = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", len(error_body))
            self.end_headers()
            self.wfile.write(error_body)
        except Exception as e:
            msg = json.dumps({"error": str(e)}).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", len(msg))
            self.end_headers()
            self.wfile.write(msg)

    def log_message(self, format, *args):
        """Log format plus lisible"""
        msg = format % args
        if "/api/bexio/" in msg:
            print(f"  [BEXIO] {msg}")
        elif any(ext in msg for ext in [".html", ".css", ".js"]):
            print(f"  [FILE]  {msg}")


if __name__ == "__main__":
    os.chdir(Path(__file__).parent)

    if not BEXIO_TOKEN:
        print("=" * 50)
        print("  ATTENTION: Token Bexio non trouve dans .env")
        print("  Creez un fichier .env avec: BEXIO_TOKEN=votre_token")
        print("=" * 50)
    else:
        print(f"  Token Bexio: ...{BEXIO_TOKEN[-20:]}")

    print(f"\n  Devis CECB -> http://localhost:{PORT}")
    print(f"  Ctrl+C pour arreter\n")

    class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    server = ThreadedServer(("", PORT), DevisHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Serveur arrete.")
        server.server_close()
