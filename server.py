#!/usr/bin/env python3
"""Local, dependency-free editor server with byte-range video streaming."""
import argparse
import json
import mimetypes
import re
import subprocess
from media_export import prepare_export
from offline_export import OfflineExports
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

ROOT = Path(__file__).resolve().parent
EXPORTS = OfflineExports(ROOT)


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in ('/api/export-source', '/api/render/upload', '/api/render/info', '/api/render/discard', '/api/render/start', '/api/render/frame', '/api/render/finish', '/api/render/cancel'):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if path == '/api/render/upload':
                result = EXPORTS.upload(unquote(self.headers.get('X-Video-Name', '')), self.rfile, length)
                self.send_json(result, 200)
                return
            if not 0 < length <= (32 * 1024 * 1024 if path == '/api/render/frame' else 4096):
                raise ValueError('Invalid export request.')
            payload = self.rfile.read(length)
            if path == '/api/render/frame':
                result = EXPORTS.frame(self.headers.get('X-Export-ID'), int(self.headers.get('X-Frame-Index', '-1')), payload)
            else:
                request = json.loads(payload)
                if not isinstance(request, dict):
                    raise ValueError('Invalid export request.')
                if path == '/api/render/start':
                    result = EXPORTS.start(request.get('name'), bool(request.get('muted')), request.get('settings'))
                elif path == '/api/render/info':
                    result = EXPORTS.info(request.get('name'))
                elif path == '/api/render/discard':
                    result = EXPORTS.discard(request.get('name'))
                elif path == '/api/render/finish':
                    result = EXPORTS.finish(request.get('id'))
                elif path == '/api/render/cancel':
                    result = EXPORTS.cancel(request.get('id'))
                else:
                    result = prepare_export(ROOT, request.get('name'))
            status = 200
        except (ValueError, TypeError) as error:
            result, status = {'error': str(error)}, 400
        except FileNotFoundError:
            result, status = {'error': 'FFmpeg and FFprobe are required to prepare original footage for export.'}, 503
        except (OSError, subprocess.SubprocessError):
            result, status = {'error': 'Could not prepare the original video for export. Check the original file and available disk space.'}, 500
        self.send_json(result, status)

    def send_json(self, result, status):
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == '/api/media':
            body = json.dumps([{'name': p.name, 'url': '/media/' + quote(p.name)}
                               for p in sorted(ROOT.iterdir())
                               if p.is_file() and not p.name.endswith('.partial.mp4') and p.suffix.lower() in ('.csv', '.mp4', '.webm', '.mov')]).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)
            return
        cached = path.startswith('/export-media/')
        base = ROOT / '.export-cache' if cached else ROOT if path.startswith('/media/') else ROOT / 'web'
        relative = path.removeprefix('/export-media/') if cached else path.removeprefix('/media/') if path.startswith('/media/') else path.lstrip('/') or 'index.html'
        if cached and not re.fullmatch(r'[a-f0-9]{64}\.mp4', relative):
            self.send_error(404)
            return
        if path.startswith('/media/') and ('/' in relative or Path(relative).suffix.lower() not in ('.csv', '.mp4', '.webm', '.mov')):
            self.send_error(404)
            return
        target = (base / relative).resolve()
        if not target.is_relative_to(base) or not target.is_file():
            self.send_error(404)
            return
        size = target.stat().st_size
        start, end = 0, size - 1
        value = self.headers.get('Range')
        if value:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', value)
            if not match or not any(match.groups()):
                self.send_error(416)
                return
            a, b = match.groups()
            start, end = (int(a), min(int(b) if b else size - 1, size - 1)) if a else (max(0, size - int(b)), size - 1)
            if start > end or start >= size:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.end_headers()
                return
        self.send_response(206 if value else 200)
        self.send_header('Content-Type', mimetypes.guess_type(target)[0] or 'application/octet-stream')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        if value:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        if self.command == 'HEAD':
            return
        try:
            with target.open('rb') as f:
                f.seek(start)
                remaining = end - start + 1
                while remaining:
                    chunk = f.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
        print(f'Telemetry Studio → http://localhost:{server.server_port}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print('\nTelemetry Studio stopped.', flush=True)
        finally:
            for token in list(EXPORTS.jobs):
                EXPORTS.cancel(token)
