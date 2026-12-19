#!/usr/bin/env python3
"""Staging release (18 Dec, Paul: "so I do not have to trigger every backup and migration manually").

Runs, for each migration named, in order, the SAME two workflows Paul used to start by hand, with the same inputs:
  1. "Database backup (verified)" (db-backup.yml): source staging, keep_staging on. It must finish with success; its Kept
     line's sha256 is read from its log and the backup is proved with staging-backup-proof.py (BACKUP_PURPOSE=c090: the
     reviewed backup implementation, restored and compared, encrypted, at most 12 h old) and must be at the stage just
     before this migration (its "source stage" line names the previous migration);
  2. "Staging database" (staging-db.yml) apply of that one migration, with evidence '<backup run> <sha256>', expected_sha,
     confirm_ref and the migration's OWN authorization phrase as Paul typed it for this release.
It stops at the first refusal or failure: nothing after it is started. It adds no permission: each started run still
waits for its environment's approval (staging-backup, staging-db) and runs every gate it has (manifest bytes, phrase,
order, backup gate, preflight, postcheck). It never approves a run, never reads a secret, and holds no database secret.

  plan   (no network): python3 staging-release.py plan     -> validates the inputs; prints the plan; exit 1 to refuse
  run    (GitHub API):  python3 staging-release.py run      -> the sequence above
Then, when asked (19 Dec, WS2), the two runs that close a release, still each its own approved Staging database run:
  3. deployed_accept of WEBSITE_SHA (staging-web's commit, as Vercel built it; worker_expected active): the deployed
     website's identity and its acceptance journeys;
  4. stage_attest (ATTEST=1), always last: its run id and applied_sha256 are printed for the stage record.
Inputs (environment): MIGRATIONS ('0160 0161', or empty for a release without migrations), AUTHORIZATIONS (the phrases,
separated by ';', in the same order), EXPECTED_SHA (full), CONFIRM_REF, REF (the branch), HEAD_SHA (the commit this run
is on), WEBSITE_SHA (optional, full), ATTEST ('1' to end with stage_attest), GH_TOKEN, REPO;
optional: POLL_S (30), FIND_S (180), BACKUP_TIMEOUT_S (9000), APPLY_TIMEOUT_S (9000), KEEP_DAYS (30).
"""
import datetime, glob, importlib.util, json, os, re, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
_spec = importlib.util.spec_from_file_location("backup_proof", os.path.join(HERE, "staging-backup-proof.py"))
proof = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(proof)  # get(): the token stays with the API
API = proof.API
KEPT = proof.KEPT
BACKUP_WF, DB_WF = "db-backup.yml", "staging-db.yml"


def fail(msg):
    print(f"::error::{msg}", flush=True)
    summary(f"**STOPPED**: {msg}")
    sys.exit(1)


def say(msg):
    print(msg, flush=True)


def summary(line):
    p = os.environ.get("GITHUB_STEP_SUMMARY")
    if p:
        with open(p, "a") as f:
            f.write(line + "\n\n")


def manifests():
    out = {}
    for path in sorted(glob.glob(os.path.join(ROOT, "docs/club/090/backend-manifest-*.json"))):
        for f in json.load(open(path)).get("files", []):
            m = re.fullmatch(r"supabase/migrations/(\d{4})_[a-z0-9_]+\.sql", f.get("migration", ""))
            if m and f.get("authorize"):
                out.setdefault(m.group(1), []).append((f["migration"], f["authorize"], os.path.relpath(path, ROOT)))
    return out


def plan():
    migs = os.environ.get("MIGRATIONS", "").split()
    website, attest = os.environ.get("WEBSITE_SHA", "").strip(), os.environ.get("ATTEST", "") == "1"
    if website and not re.fullmatch(r"[0-9a-f]{40}", website):
        fail("website_sha must be the full commit staging-web is at (40 lower-case hex), or empty.")
    if not migs and not website and not attest:
        fail("nothing to do: give migrations, a website_sha, or attest.")
    phrases = [p.strip() for p in os.environ.get("AUTHORIZATIONS", "").split(";") if p.strip()]
    sha, head = os.environ.get("EXPECTED_SHA", "").strip(), os.environ.get("HEAD_SHA", "").strip()
    ref = os.environ.get("CONFIRM_REF", "").strip()
    if migs and not all(re.fullmatch(r"\d{4}", m) for m in migs):
        fail("migrations must be four-digit numbers separated by spaces, e.g. '0160 0161'.")
    if len(set(migs)) != len(migs) or migs != sorted(migs):
        fail("migrations must be in increasing order, each once.")
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        fail("expected_sha must be the full reviewed commit (40 lower-case hex).")
    if sha != head:
        fail(f"this run is on {head[:12]}, not the reviewed commit {sha[:12]}: start it from the branch at that commit.")
    if not re.fullmatch(r"[a-z]{20}", ref):
        fail("confirm_ref must be the staging project ref exactly as 'check' reports it.")
    if not migs:
        say(f"plan: at {sha[:12]}: " + ", ".join(x for x in [website and f"deployed_accept {website[:12]}", attest and "stage_attest"] if x))
        return [], None
    if len(phrases) != len(migs):
        fail(f"{len(migs)} migration(s) but {len(phrases)} authorization phrase(s): give each migration's own phrase, in order, separated by ';'.")
    man = manifests()
    files = sorted(os.path.basename(p) for p in glob.glob(os.path.join(ROOT, "supabase/migrations/*.sql")))
    nums = [f[:4] for f in files]
    steps = []
    for m, p in zip(migs, phrases):
        rows = man.get(m, [])
        if len(rows) != 1:
            fail(f"{m} is not in exactly one stage manifest (docs/club/090/backend-manifest-*.json): this workflow applies only reviewed stage files.")
        mig, want, path = rows[0]
        if not os.path.isfile(os.path.join(ROOT, mig)):
            fail(f"{mig} is not on this commit.")
        if p != want:
            fail(f"{m}: the authorization must be exactly '{want}' ({path}); nothing was started.")
        steps.append((m, p))
    i = nums.index(migs[0])
    if nums[i:i + len(migs)] != migs:
        fail(f"migrations must be consecutive files of supabase/migrations: after {migs[0]} comes {nums[i + 1:i + len(migs)]}.")
    if i == 0:
        fail("the first migration has no previous one to back up at.")
    prev = nums[i - 1]
    say(f"plan: at {sha[:12]}, from stage {prev}: " + ", ".join([f"backup then apply {m}" for m, _ in steps]
        + [x for x in [website and f"deployed_accept {website[:12]}", attest and "stage_attest"] if x]))
    return steps, prev


def post(url, token, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST", headers={
        "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": proof.UA,
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json"})
    try:
        with proof._OPENER.open(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        fail(f"starting {url.rsplit('/', 2)[-2]} was refused (HTTP {e.code}); the job needs 'actions: write'.")


def busy(token, repo):
    for wf in (BACKUP_WF, DB_WF):
        for st in ("in_progress", "queued", "waiting", "pending", "requested"):
            runs = proof.get(f"{API}/repos/{repo}/actions/workflows/{wf}/runs?status={st}&per_page=5", token, what=wf).get("workflow_runs", [])
            if runs:
                return f"{wf} run {runs[0]['id']} is {st}"
    return ""


def start(token, repo, wf, ref, sha, inputs, seen):
    t0 = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=5)
    post(f"{API}/repos/{repo}/actions/workflows/{wf}/dispatches", token, {"ref": ref, "inputs": inputs})
    deadline = time.time() + int(os.environ.get("FIND_S", "180"))
    while True:
        runs = proof.get(f"{API}/repos/{repo}/actions/workflows/{wf}/runs?event=workflow_dispatch&branch={ref}&per_page=20",
                         token, what=wf).get("workflow_runs", [])
        new = [r for r in runs if r["id"] not in seen and r.get("head_sha") == sha
               and datetime.datetime.fromisoformat(r["created_at"].replace("Z", "+00:00")) >= t0]
        if len(new) > 1:
            fail(f"{wf}: {len(new)} new runs appeared at once ({', '.join(str(r['id']) for r in new)}); which one this release started is not certain. Nothing more was started.")
        if new:
            seen.add(new[0]["id"])
            return new[0]["id"]
        if time.time() > deadline:
            fail(f"{wf}: the started run did not appear within {os.environ.get('FIND_S', '180')} s.")
        time.sleep(5)


def wait(token, repo, run_id, what, timeout):
    deadline, last = time.time() + timeout, ""
    while True:
        run = proof.get(f"{API}/repos/{repo}/actions/runs/{run_id}", token, what=f"run {run_id}")
        if run.get("status") == "completed":
            return run.get("conclusion"), run.get("html_url", "")
        if run.get("status") != last:
            last = run.get("status")
            say(f"  {what} run {run_id}: {last}" + (" (waiting for its environment's approval on GitHub)" if last == "waiting" else ""))
        if time.time() > deadline:
            fail(f"{what} run {run_id} did not finish within {timeout // 60} min (still {last}); it was left as it is, nothing more was started.")
        time.sleep(int(os.environ.get("POLL_S", "30")))


def logs_of(token, repo, run_id):
    text = ""
    for job in proof.get(f"{API}/repos/{repo}/actions/runs/{run_id}/jobs?per_page=100", token, what=f"run {run_id} jobs").get("jobs", []):
        text += proof.get(f"{API}/repos/{repo}/actions/jobs/{job['id']}/logs", token, raw=True, what=f"job {job['id']} log")
    return "\n".join(re.sub(r"^\S+Z ", "", line) for line in text.split("\n"))


def prove(bid, bsha):
    """The same proof staging-db.yml's backup gate runs (c090: reviewed implementation, restored, compared, encrypted, age)."""
    env = dict(os.environ, BACKUP_RUN_ID=str(bid), BACKUP_SHA256=bsha, BACKUP_PURPOSE="c090")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "staging-backup-proof.py")], env=env, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def run():
    steps, prev = plan()
    if prev is None:
        prev = ""
    token, repo, ref = os.environ["GH_TOKEN"], os.environ["REPO"], os.environ["REF"]
    sha, confirm = os.environ["EXPECTED_SHA"], os.environ["CONFIRM_REF"]
    b = busy(token, repo)
    if b:
        fail(f"{b}: a release runs alone. Nothing was started.")
    seen, done = set(), []
    summary(f"### Staging release at `{sha[:12]}`\n\n" + " → ".join([f"backup, apply {m}" for m, _ in steps] + ["deployed_accept"] * bool(os.environ.get("WEBSITE_SHA")) + ["stage_attest"] * (os.environ.get("ATTEST") == "1")))
    for m, phrase in steps:
        say(f"== {m}: verified backup at {prev}")
        bid = start(token, repo, BACKUP_WF, ref, sha, {"source": "staging", "keep_days": os.environ.get("KEEP_DAYS", "30"), "keep_staging": "true"}, seen)
        concl, url = wait(token, repo, bid, "backup", int(os.environ.get("BACKUP_TIMEOUT_S", "9000")))
        if concl != "success":
            fail(f"backup run {bid} ended '{concl}' ({url}): {m} was not applied, nothing after it was started.")
        log = logs_of(token, repo, bid)
        kept = KEPT.findall(log)
        if len(kept) != 1:
            fail(f"backup run {bid} shows {len(kept)} Kept lines; exactly one is required. {m} was not applied.")
        bsha = kept[0][1]
        code, out = prove(bid, bsha)
        if code != 0:
            fail(f"backup run {bid} is not a valid proof ({out.strip().splitlines()[-1:] or ['no output']}): {m} was not applied.")
        st = re.findall(r"^BACKUP_STAGE=(\d+)\|(\d{4})_", out, re.M)
        if len(st) != 1 or st[0][1] != prev:
            fail(f"backup run {bid} is at stage {st[0][1] if len(st) == 1 else '?'}, not {prev}: {m} was not applied.")
        say(f"  backup {bid} kept, sha256 {bsha}, stage {prev}: proved")
        summary(f"- {m}: backup [{bid}]({url}) at {prev}, sha256 `{bsha}`")
        say(f"== {m}: apply")
        aid = start(token, repo, DB_WF, ref, sha, {"action": "apply", "migrations": m, "confirm_ref": confirm,
                                                  "expected_sha": sha, "authorize": phrase, "evidence": f"{bid} {bsha}"}, seen)
        concl, url = wait(token, repo, aid, "apply", int(os.environ.get("APPLY_TIMEOUT_S", "9000")))
        if concl != "success":
            fail(f"apply run {aid} of {m} ended '{concl}' ({url}): read its log before anything else; nothing after it was started.")
        say(f"  {m} applied (run {aid})")
        summary(f"- {m}: applied, run [{aid}]({url})")
        done.append(m); prev = m
    website, attest = os.environ.get("WEBSITE_SHA", "").strip(), os.environ.get("ATTEST", "") == "1"
    if website:
        say(f"== deployed_accept {website[:12]}")
        did = start(token, repo, DB_WF, ref, sha, {"action": "deployed_accept", "confirm_ref": confirm, "expected_sha": website,
                                                   "worker_expected": "active", "known_gaps": ""}, seen)
        concl, url = wait(token, repo, did, "deployed_accept", int(os.environ.get("APPLY_TIMEOUT_S", "9000")))
        if concl != "success":
            fail(f"deployed_accept run {did} ended '{concl}' ({url}): the website is not accepted; nothing after it was started.")
        if "DEPLOYED ACCEPTANCE: PASS" not in logs_of(token, repo, did):
            fail(f"deployed_accept run {did} succeeded but its log has no 'DEPLOYED ACCEPTANCE: PASS': nothing after it was started.")
        summary(f"- website `{website[:12]}`: deployed and accepted, run [{did}]({url})")
    if attest:
        say("== stage_attest (last)")
        aid = start(token, repo, DB_WF, ref, sha, {"action": "stage_attest"}, seen)
        concl, url = wait(token, repo, aid, "stage_attest", int(os.environ.get("APPLY_TIMEOUT_S", "9000")))
        if concl != "success":
            fail(f"stage_attest run {aid} ended '{concl}' ({url}).")
        m = re.search(r"STAGE ATTESTATION: staging=(\d{4}) contiguous=yes applied=(\d+) applied_sha256=([0-9a-f]{64})", logs_of(token, repo, aid))
        if not m:
            fail(f"stage_attest run {aid} shows no contiguous attestation line.")
        if done and m.group(1) != prev:
            fail(f"stage_attest run {aid} reads staging={m.group(1)}, not {prev}.")
        summary(f"- stage record values: `staging={m.group(1)}` `staging_attested_run_id={aid}` `staging_applied_sha256={m.group(3)}`")
        say(f"STAGE RECORD VALUES: staging={m.group(1)} run={aid} applied_sha256={m.group(3)}")
    summary(f"**DONE**: {' '.join(done) or 'no migration'} applied; staging is at {prev or 'its stage'}.")
    say(f"STAGING RELEASE DONE: {' '.join(done) or 'no migration'} applied")


if __name__ == "__main__":
    {"plan": plan, "run": run}.get((sys.argv[1:] or [""])[0], lambda: fail("usage: staging-release.py plan|run"))()
