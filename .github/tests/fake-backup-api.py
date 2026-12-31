#!/usr/bin/env python3
"""A local stand-in for the four GitHub API answers staging-backup-proof.py reads about one backup run (the run, its
jobs, the job log, its artifacts) and the git trees answer for the run's commit. For the staging rehearsal's
whole-workflow runs (workflow-run.py): the placement job's real proof step talks to this server through
GITHUB_API_URL. The tree is the shape GitHub returns (checked against the real API: .github/tests/backup-proof-real-tree.sh).

  python3 -I .github/tests/fake-backup-api.py <scenario.json>     prints "port <n>", then serves until killed

scenario.json: {"repo", "run_id", "token", "run": {...}, "log": "...", "artifacts": [...], "tree": {...}}; it is read
again for every request, so a test can change the scenario between runs without restarting the server.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PATH = sys.argv[1]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        s = json.load(open(PATH))
        base = f"/repos/{s['repo']}"
        if self.headers.get("Authorization") != f"Bearer {s['token']}":
            return self.send(401, b"{}")
        p = self.path
        print(f"GET {p}", flush=True)
        if p == f"{base}/actions/runs/{s['run_id']}":
            return self.send(200, json.dumps(s["run"]).encode())
        if p.startswith(f"{base}/actions/runs/{s['run_id']}/jobs"):
            return self.send(200, json.dumps({"jobs": [{"id": 7}]}).encode())
        if p == f"{base}/actions/jobs/7/logs":
            return self.send(200, s["log"].encode(), "text/plain")
        if p.startswith(f"{base}/actions/runs/{s['run_id']}/artifacts"):
            return self.send(200, json.dumps({"artifacts": s["artifacts"]}).encode())
        if p == f"{base}/git/trees/{s['run'].get('head_sha')}?recursive=1":
            return self.send(200, json.dumps(s["tree"]).encode())
        return self.send(404, b"{}")


srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
print(f"port {srv.server_address[1]}", flush=True)
srv.serve_forever()
