"""Exercise npm resolution on loopback using verified release tarballs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from threading import Thread

from release import verify

if len(sys.argv) < 2 or sys.argv[2:] not in ([], ['--host-only']):
    raise SystemExit('Usage: python3 scripts/registry-smoke.py DIRECTORY [--host-only]')
directory = Path(sys.argv[1])
kind = 'candidate'
if '--host-only' in sys.argv[2:]:
    # Local staging can exercise one platform. Release acceptance always
    # uses the full seven-package candidate, including optional lock entries.
    kind = subprocess.check_output(
        ['node', '-p', 'process.platform + "-" + process.arch'], text=True).strip()
packages = verify(directory, kind)['packages']
routes = {}


class Registry(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in routes:
            self.send_error(404)
            return
        data, mime = routes[self.path]
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), Registry) as server:
    origin = 'http://127.0.0.1:' + str(server.server_port)
    for name, package in packages.items():
        file = directory / package['file']
        with tarfile.open(file, 'r:gz') as archive:
            metadata = json.load(archive.extractfile('package/package.json'))
        url = '/' + name + '/-/' + file.name
        metadata['dist'] = dict(integrity=package['integrity'], tarball=origin + url)
        version = metadata['version']
        tag = 'next' if name == 'contextstudio' else 'latest'
        doc = {'name': name, 'versions': {version: metadata}, 'dist-tags': {tag: version}}
        routes['/' + name] = (json.dumps(doc).encode(), 'application/json')
        routes[url] = (file.read_bytes(), 'application/octet-stream')
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        subprocess.run(['node', 'scripts/smoke-install.mjs', directory, 'fixtures', 'loopback', origin], check=True)
    finally:
        server.shutdown()
