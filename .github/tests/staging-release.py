#!/usr/bin/env python3
"""Tests of .github/scripts/staging-release.py against a local stand-in for the GitHub Actions API (no network, no token
of GitHub's). The stand-in starts a run for each dispatch, records its inputs, and finishes it with the outcome the
scenario gives; the backup proof is replaced by the scenario's answer (the proof itself is tested by
staging-backup-proof-090.py and -http.py, and staging-db.yml runs it again before applying).
Each test: what was started, in which order, with which inputs, and that NOTHING is started after a refusal."""
import datetime, importlib.util, json, os, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHA, REF, CONF, TOKEN = "c64bcc30151c41b0376de99cc6ee4f46e755bb4a", "int/pilot-26nov-staging", "pwznauyioqykdwodwpvx", "t-123"
P60, P61 = "apply 0160 coaching chat and lifecycle on staging", "apply 0161 s12 final hardening on staging"
KSHA = "ab" * 32
S = {}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, obj=None, raw=None):
        b = raw.encode() if raw is not None else json.dumps(obj or {}).encode()
        self.send_response(code); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def ok(self): return self.headers.get("Authorization") == f"Bearer {TOKEN}"
    def do_POST(self):
        if not self.ok(): return self.send(401)
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        wf = self.path.split("/workflows/")[1].split("/")[0]
        S["n"] += 1; rid = 1000 + S["n"]
        out = S["outcome"](wf, body["inputs"], len([d for d in S["dispatches"] if d[0] == wf]))
        S["dispatches"].append((wf, body["inputs"], body["ref"]))
        now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
        for i in range(out.get("copies", 1)):
            S["runs"][rid + i * 100] = {"id": rid + i * 100, "wf": wf, "head_sha": out.get("sha", SHA), "created_at": now,
                                        "polls": 0, "end": out.get("end", "success"), "log": out.get("log", ""), "never": out.get("never")}
        return self.send(204, raw="")
    def do_GET(self):
        if not self.ok(): return self.send(401)
        p = self.path
        if "/actions/workflows/" in p and "/runs" in p:
            wf = p.split("/workflows/")[1].split("/")[0]
            if "status=" in p:
                st = p.split("status=")[1].split("&")[0]
                return self.send(200, {"workflow_runs": [{"id": 9} for _ in range(1) if S.get("busy") == (wf, st)]})
            return self.send(200, {"workflow_runs": [{"id": r["id"], "head_sha": r["head_sha"], "created_at": r["created_at"]}
                                                     for r in S["runs"].values() if r["wf"] == wf]})
        if "/actions/jobs/" in p and p.endswith("/logs"):
            rid = int(p.split("/jobs/")[1].split("/")[0])
            return self.send(200, raw="\n".join("2026-12-18T20:00:00.0000000Z " + l for l in S["runs"][rid]["log"].split("\n")))
        if p.endswith("/jobs?per_page=100"):
            rid = int(p.split("/runs/")[1].split("/")[0])
            return self.send(200, {"jobs": [{"id": rid}]})
        if "/actions/runs/" in p:
            r = S["runs"][int(p.rsplit("/", 1)[1])]
            r["polls"] += 1
            done = r["polls"] >= 3 and not r["never"]
            return self.send(200, {"id": r["id"], "status": "completed" if done else ("waiting" if r["polls"] == 1 else "in_progress"),
                                   "conclusion": r["end"] if done else None, "html_url": f"https://x/{r['id']}"})
        return self.send(404)


srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ.update(GITHUB_API_URL=f"http://127.0.0.1:{srv.server_address[1]}", GH_TOKEN=TOKEN, REPO="paulsaad/courtbook",
                  REF=REF, POLL_S="0", FIND_S="2", BACKUP_TIMEOUT_S="5", APPLY_TIMEOUT_S="5")
os.environ.pop("GITHUB_STEP_SUMMARY", None)
spec = importlib.util.spec_from_file_location("rel", os.path.join(ROOT, ".github/scripts/staging-release.py"))
rel = importlib.util.module_from_spec(spec); spec.loader.exec_module(rel)
rel.time.sleep = lambda s: None
KEPT_LOG = f"RESTORE VERIFIED: x\nKept: courtbook-staging-20261218-2000.tar.gpg  sha256 {KSHA}"
fails = 0


ATT_LOG = "STAGE ATTESTATION: staging=0161 contiguous=yes applied=153 applied_sha256=" + "fe" * 32 + " read_at=x"
DA_LOG = "summary: 41 ok, 0 FAIL\nDEPLOYED ACCEPTANCE: PASS"
def default_outcome(wf, inputs, k):
    if wf == "db-backup.yml": return {"log": KEPT_LOG}
    if inputs.get("action") == "stage_attest": return {"log": ATT_LOG}
    if inputs.get("action") == "deployed_accept": return {"log": DA_LOG}
    return {}

def scenario(outcome=default_outcome, proof=None, busy=None,
             migs="0160 0161", auth=f"{P60}; {P61}", sha=SHA, head=SHA, mode="run", website="", attest=""):
    S.update(n=0, dispatches=[], runs={}, outcome=outcome, busy=busy)
    stage = {"0160": "0159_coaching_platform.sql", "0161": "0160_coaching_chat_lifecycle.sql"}
    calls = []
    def prove(bid, bsha):
        calls.append(bid)
        if proof: return proof(len(calls))
        applied = [d for d in S["dispatches"] if d[0] == "staging-db.yml" and d[1].get("action") == "apply"]
        nxt = migs.split()[len(applied)]
        return 0, f"ok\nBACKUP_CREATED=2026-12-18T20:00:00+00:00\nBACKUP_STAGE=151|{stage[nxt]}"
    rel.prove = prove
    os.environ.update(MIGRATIONS=migs, AUTHORIZATIONS=auth, EXPECTED_SHA=sha, HEAD_SHA=head, CONFIRM_REF=CONF, WEBSITE_SHA=website, ATTEST=attest)
    try:
        getattr(rel, mode)(); code = 0
    except SystemExit as e:
        code = e.code
    return code, [(d[0].split(".")[0], d[1].get("migrations", "") or d[1].get("action", "")) for d in S["dispatches"]], S["dispatches"]


def check(name, cond, got=""):
    global fails
    print(("ok    " if cond else "FAIL  ") + name + ("" if cond else f" — got {got}")); fails += 0 if cond else 1


code, seq, d = scenario()
check("T1 two migrations: backup, apply 0160, backup, apply 0161, in that order, then done", code == 0 and seq ==
      [("db-backup", ""), ("staging-db", "0160"), ("db-backup", ""), ("staging-db", "0161")], (code, seq))
a = d[1][1]
check("T1 apply inputs: action, one migration, confirm_ref, expected_sha, its own phrase, evidence '<backup run> <sha256>'",
      a == {"action": "apply", "migrations": "0160", "confirm_ref": CONF, "expected_sha": SHA, "authorize": P60, "evidence": f"1001 {KSHA}"}, a)
check("T1 backup inputs: staging, kept; every run started on the release branch",
      d[0][1] == {"source": "staging", "keep_days": "30", "keep_staging": "true"} and all(x[2] == REF for x in d), d[0])
check("T1 the second apply uses the second backup and the second phrase", d[3][1]["evidence"] == f"1003 {KSHA}" and d[3][1]["authorize"] == P61, d[3][1])
code, seq, _ = scenario(lambda wf, i, k: {"end": "failure"} if wf == "db-backup.yml" else {})
check("T2 backup fails: nothing applied, nothing more started", code == 1 and seq == [("db-backup", "")], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"log": KEPT_LOG} if wf == "db-backup.yml" else {"end": "failure"})
check("T3 apply of 0160 fails: no further backup or apply", code == 1 and seq == [("db-backup", ""), ("staging-db", "0160")], (code, seq))
code, seq, _ = scenario(proof=lambda n: (1, "::error::run 1001 does not show exactly one 'RESTORE VERIFIED' line"))
check("T4 the backup proof refuses: nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
code, seq, _ = scenario(proof=lambda n: (0, "ok\nBACKUP_STAGE=150|0158_s11_internal_helper_grants.sql"))
check("T5 backup at another stage (0158, not 0159): nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"log": KEPT_LOG + "\n" + KEPT_LOG} if wf == "db-backup.yml" else {})
check("T6 two Kept lines: nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
for name, kw in [("a wrong phrase", dict(auth=f"apply 0160 on staging; {P61}")), ("phrases swapped", dict(auth=f"{P61}; {P60}")),
                 ("one phrase for two migrations", dict(auth=P60)), ("the run on another commit", dict(head="f" * 40)),
                 ("not consecutive (0159 0161)", dict(migs="0159 0161", auth=f"apply 0159 coaching platform on staging; {P61}")),
                 ("out of order", dict(migs="0161 0160", auth=f"{P61}; {P60}")), ("a number outside every stage manifest", dict(migs="0149", auth="x")),
                 ("expected_sha short", dict(sha=SHA[:12]))]:
    code, seq, _ = scenario(**kw)
    check(f"T7 refused before anything starts: {name}", code == 1 and seq == [], (code, seq))
code, seq, _ = scenario(busy=("staging-db.yml", "waiting"))
check("T8 a staging-db run is waiting: nothing started", code == 1 and seq == [], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"log": KEPT_LOG, "copies": 2} if wf == "db-backup.yml" else {})
check("T9 two new backup runs appear at once: refused (which one is ours is not certain), nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"sha": "e" * 40} if wf == "db-backup.yml" else {})
check("T10 the started run is not found on this commit: refused, nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
W = "b86d258bc58565aeca5e1b993748eda662a41376"
code, seq, d = scenario(website=W, attest="1")
check("T13 a full release: two migrations, then deployed_accept of the website, then stage_attest last",
      code == 0 and [x[1] for x in seq] == ["", "0160", "", "0161", "deployed_accept", "stage_attest"]
      and d[4][1] == {"action": "deployed_accept", "confirm_ref": CONF, "expected_sha": W, "worker_expected": "active", "known_gaps": ""}
      and d[5][1] == {"action": "stage_attest"}, (code, seq))
code, seq, d = scenario(migs="", auth="", website=W, attest="1")
check("T14 a release without migrations (website and app only): deployed_accept, then stage_attest; no backup", code == 0 and [x[1] for x in seq] == ["deployed_accept", "stage_attest"], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"log": "summary: 40 ok, 1 FAIL"} if i.get("action") == "deployed_accept" else default_outcome(wf, i, k), migs="", auth="", website=W, attest="1")
check("T15 deployed acceptance without its PASS line: stops; no stage_attest", code == 1 and [x[1] for x in seq] == ["deployed_accept"], (code, seq))
code, seq, _ = scenario(lambda wf, i, k: {"log": ATT_LOG.replace("0161", "0160")} if i.get("action") == "stage_attest" else default_outcome(wf, i, k), attest="1")
check("T16 an attestation at another stage than the release reached: refused", code == 1 and seq[-1][1] == "stage_attest", (code, seq))
# recovery: the first start stops at 0161's backup; a second start with what is left completes it
code, seq, _ = scenario(lambda wf, i, k: {"end": "failure"} if wf == "db-backup.yml" and k == 1 else default_outcome(wf, i, k))
code2, seq2, _ = scenario(migs="0161", auth=P61)
check("T17 recovery: stopped after 0160 (backup of 0161 failed); restarted with '0161' alone, it completes",
      code == 1 and [x[1] for x in seq] == ["", "0160", ""] and code2 == 0 and [x[1] for x in seq2] == ["", "0161"], (seq, seq2))
code, seq, _ = scenario(migs="", auth="")
check("T18 nothing to do: refused before anything starts", code == 1 and seq == [], (code, seq))
code, seq, _ = scenario(migs="", auth="", website="abc")
check("T19 a short website commit: refused before anything starts", code == 1 and seq == [], (code, seq))
os.environ["BACKUP_TIMEOUT_S"] = "0"
code, seq, _ = scenario(lambda wf, i, k: {"never": True} if wf == "db-backup.yml" else {})
check("T11 the backup never finishes (approval not given): stops, nothing applied", code == 1 and seq == [("db-backup", "")], (code, seq))
os.environ["BACKUP_TIMEOUT_S"] = "5"
code, seq, _ = scenario(mode="plan")
check("T12 plan alone makes no request", code == 0 and seq == [], (code, seq))
srv.shutdown()
print(f"staging release: {'PASS' if not fails else 'FAIL'} ({fails} failure(s))"); sys.exit(1 if fails else 0)
