import hashlib
import hmac
import json
import sqlite3
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

PAGE = Path(__file__).with_name("miniapp.html")


def identity(raw, token, now):
    fields = dict(parse_qsl(raw, strict_parsing=True, max_num_fields=32))
    supplied = fields.pop("hash", "")
    check = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    key = hmac.digest(b"WebAppData", token.encode(), hashlib.sha256)
    expected = hmac.new(key, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, supplied) or not 0 <= now - int(fields["auth_date"]) <= 3600:
        raise ValueError
    return json.loads(fields["user"])


def start_server(port, token, dispatch):
    class Handler(BaseHTTPRequestHandler):
        def send(self, status, data, mime="application/json"):
            self.send_response(status)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            path = urlsplit(self.path).path
            if path in {"/expenses", "/expenses/"}:
                self.send_response(302)
                self.send_header("Location", "https://hisobcha-kunlik-daftar.markusxonn.chatgpt.site/")
                self.end_headers()
                return
            if path != "/":
                return self.send_error(404)
            self.send(200, PAGE.read_bytes(), "text/html")

        def do_POST(self):
            if self.path != "/api":
                return self.send_error(404)
            now = int(time.time())
            try:
                user = identity(self.headers.get("X-Telegram-Init-Data", ""), token, now)
            except (ValueError, TypeError, KeyError):
                return self.send(401, b'{}')
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size <= 2048:
                    return self.send(400, b'{}')
                request = json.loads(self.rfile.read(size))
            except (ValueError, TypeError, UnicodeDecodeError):
                return self.send(400, b'{}')
            if not isinstance(request, dict):
                return self.send(400, b'{}')
            try:
                result = dispatch(user, request, now)
            except PermissionError:
                return self.send(403, b'{}')
            except ValueError as exc:
                return self.send(422, json.dumps({"error": str(exc)}).encode())
            except (KeyError, TypeError, AttributeError):
                return self.send(400, b'{}')
            except sqlite3.OperationalError:
                return self.send(503, b'{}')
            self.send(200, json.dumps(result).encode())

    server = ThreadingHTTPServer(("", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
