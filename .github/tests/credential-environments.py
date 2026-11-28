#!/usr/bin/env python3
"""G1/G2: every credential is read only by a job in the GitHub environment that holds it.

Static check of .github/workflows/*.yml (reads files only; runs nothing, needs no secret).
Exit 0 when every rule holds, 1 with one line per violation otherwise.

  python3 .github/tests/credential-environments.py [workflows-dir]
"""
import pathlib, re, sys
import yaml

WF = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".github/workflows")
EAS_EXPR = "${{ inputs.app == 'live' && 'eas-live' || 'eas' }}"
BACKUP_EXPR_PARTS = ("'live-backup'", "'staging-backup'")

# secret -> environments (exact `environment:` values) allowed to read its value
EAS = {"EXPO_TOKEN", "SENTRY_AUTH_TOKEN"}
STAGING_DB = {"STAGING_DB_URL", "STAGING_SERVICE_ROLE_KEY", "STAGING_TESTER_PASSWORD"}
ALLOWED = {name: {EAS_EXPR} for name in EAS}
ALLOWED.update({name: {"staging-db"} for name in STAGING_DB})
ALLOWED["STAGING_DB_URL"].add("BACKUP")          # db-backup: staging-backup (its own copy)
for name in ("LIVE_DB_URL", "BACKUP_PASSPHRASE"):
    ALLOWED[name] = {"BACKUP"}
for name in ("CRON_SECRET", "CRON_SECRET_STAGING", "VERCEL_BYPASS_STAGING", "DELETION_RETRY_URL_STAGING"):
    ALLOWED[name] = {"staging-deletion-retry"}
for name in ("AUTH_MONITOR_HEALTHCHECKS", "AUTH_MONITOR_LOGS_TOKEN", "AUTH_MONITOR_SENTRY_CRONS"):
    ALLOWED[name] = {"auth-monitor"}
PUBLIC = {"STAGING_SUPABASE_URL", "STAGING_ANON_KEY", "SENTRY_DSN", "GITHUB_TOKEN"}  # stay repository-level
GUARD_JOBS = {"target": ("eas-target", EAS), "placement": ("placement", STAGING_DB)}
# db-url-check.yml: the read-only test of STAGING_DB_URL in an environment. Its check job names the
# environment chosen by hand and must work while a repository copy still exists, so it has no
# placement guard; instead it is held to exactly this shape (see the rules below).
DBCHECK_FILE, DBCHECK_EXPR, DBCHECK_ENVS = "db-url-check.yml", "${{ inputs.environment }}", {"staging-db", "staging-backup"}
DBCHECK_RUN = "python3 -I .github/scripts/db-url-check.py"

REF = re.compile(r"secrets\.([A-Za-z0-9_]+)(\s*(?:!=|==)\s*'')?")
errors = []

def err(wf, job, msg):
    errors.append(f"{wf}:{job}: {msg}")

def env_of(job):
    e = job.get("environment")
    if isinstance(e, dict):
        e = e.get("name")
    if isinstance(e, str) and all(p in e for p in BACKUP_EXPR_PARTS):
        return "BACKUP"
    return e

def triggers(doc):
    on = doc.get("on", doc.get(True))
    if isinstance(on, str):
        return {on}
    if isinstance(on, list):
        return set(on)
    return set(on or {})

for path in sorted(WF.glob("*.yml")):
    text = path.read_text()
    doc = yaml.safe_load(text)
    name = path.name
    trig = triggers(doc)
    for bad in ("pull_request_target", "workflow_run"):
        if bad in trig:
            err(name, "-", f"trigger {bad} is not allowed in this repository")
    if "secrets." in yaml.safe_dump(doc.get("env", {})):
        err(name, "-", "workflow-level env reads a secret (every job would get it)")
    jobs = doc.get("jobs", {})
    for jname, job in jobs.items():
        body = yaml.safe_dump(job, width=10_000)
        env = env_of(job)
        needs = job.get("needs", [])
        needs = [needs] if isinstance(needs, str) else list(needs)
        used = set()
        for m in REF.finditer(body):
            secret, presence = m.group(1), m.group(2)
            if presence:
                context_ok = name == DBCHECK_FILE and jname == "context" and secret == "STAGING_DB_URL"
                if env is not None or (jname not in GUARD_JOBS and not context_ok):
                    err(name, jname, f"presence check of {secret} outside a guard job without environment")
                continue
            used.add(secret)
            if secret in PUBLIC:
                continue
            if secret not in ALLOWED:
                err(name, jname, f"secret {secret} is not classified (add it to an environment or to PUBLIC)")
            elif env == DBCHECK_EXPR:
                if name != DBCHECK_FILE or secret != "STAGING_DB_URL":
                    err(name, jname, f"reads {secret} in a hand-chosen environment (only {DBCHECK_FILE} may, and only STAGING_DB_URL)")
            elif env not in ALLOWED[secret]:
                err(name, jname, f"reads {secret} in environment {env!r}; allowed: {sorted(ALLOWED[secret])}")
        if env == DBCHECK_EXPR and name == DBCHECK_FILE:
            inputs = ((doc.get("on", doc.get(True)) or {}).get("workflow_dispatch") or {}).get("inputs") or {}
            opts = set((inputs.get("environment") or {}).get("options") or [])
            if not opts or not opts <= DBCHECK_ENVS:
                err(name, jname, f"environment choices must be within {sorted(DBCHECK_ENVS)} (got {sorted(opts)})")
            if trig != {"workflow_dispatch"}:
                err(name, jname, f"must be manual only (triggers: {sorted(trig)})")
            readers = [s for s in job.get("steps", []) if "secrets." in yaml.safe_dump(s)]
            if len(readers) != 1 or readers[0].get("run") != DBCHECK_RUN or set(readers[0].get("env", {})) != {"DB_URL", "ENV_NAME"}:
                err(name, jname, f"the only step with a secret must be `{DBCHECK_RUN}` with env DB_URL and ENV_NAME")
            if (job.get("permissions") or {}) != {"contents": "read"} or doc.get("permissions") != {}:
                err(name, jname, "permissions must be {} for the workflow and contents: read for this job")
        if used & EAS and used & STAGING_DB:
            err(name, jname, "reads both Expo/Sentry and staging-database credentials")
        # gated jobs need their guard, and the guard must check every privileged secret the job reads
        for guard, (mode, covers) in GUARD_JOBS.items():
            gated = (guard == "target" and env == EAS_EXPR) or (guard == "placement" and env == "staging-db")
            if not gated:
                continue
            if guard not in needs:
                err(name, jname, f"environment {env} without needs: {guard}")
                continue
            g = jobs.get(guard) or {}
            if env_of(g) is not None:
                err(name, guard, "guard job must name no environment")
            gbody = yaml.safe_dump(g, width=10_000)
            if f"secret-guard.sh {mode}" not in gbody:
                err(name, guard, f"guard job does not run secret-guard.sh {mode}")
            for s in covers:
                if f"REPO_{s}: ${{{{ secrets.{s} != '' }}}}" not in gbody:
                    err(name, guard, f"guard does not check that {s} is not a repository secret")
        # Expo jobs: app input is exactly live|staging; in-job target check before any build/publish
        if env == EAS_EXPR:
            opts = (((doc.get("on", doc.get(True)) or {}).get("workflow_dispatch") or {}).get("inputs") or {}).get("app", {}).get("options")
            if sorted(opts or []) != ["live", "staging"]:
                err(name, jname, f"app input options must be exactly live, staging (got {opts})")
            if trig != {"workflow_dispatch"}:
                err(name, jname, f"Expo job must be manual only (triggers: {sorted(trig)})")
            steps = job.get("steps", [])
            runs = [str(s.get("run", "")) for s in steps]
            acts = [i for i, r in enumerate(runs) if re.search(r"\beas (build|update)\b", r)]
            if any(re.search(r"eas-app-env\.sh", r) for r in runs):
                chk = [i for i, s in enumerate(steps) if "secret-guard.sh eas-in-job" in str(s.get("run", ""))]
                envs = [i for i, r in enumerate(runs) if "eas-app-env.sh" in r]
                if not chk:
                    err(name, jname, "no in-job target check (secret-guard.sh eas-in-job)")
                else:
                    if chk[0] < envs[0]:
                        err(name, jname, "in-job target check runs before eas-app-env.sh sets the channel")
                    if acts and min(acts) < chk[0]:
                        err(name, jname, "eas build/update runs before the in-job target check")
                    if steps[chk[0]].get("env", {}).get("TARGET_ENV") != EAS_EXPR:
                        err(name, jname, "in-job check's TARGET_ENV differs from the job's environment")
            for r in runs:
                for line in re.findall(r"eas update:republish[^\n]*", r):
                    if '--destination-branch "$CHANNEL"' not in line:
                        err(name, jname, "update:republish without --destination-branch \"$CHANNEL\"")
                for line in re.findall(r"eas update (?:--[^\n]*)", r):
                    if '--channel "$CHANNEL"' not in line:
                        err(name, jname, "eas update without --channel \"$CHANNEL\"")
                if "update:republish" in r and 'eas update:view "$GROUP"' not in r:
                    err(name, jname, "update:republish without checking the group's branch first")
        # staging-db jobs: no Sentry upload token, and uploads switched off explicitly
        if env == "staging-db" and "SENTRY_DISABLE_AUTO_UPLOAD" in body:
            v = (job.get("env") or {}).get("SENTRY_DISABLE_AUTO_UPLOAD")
            if v != "true":
                err(name, jname, f"SENTRY_DISABLE_AUTO_UPLOAD must be \"true\" here (got {v!r})")

if errors:
    print("\n".join(errors))
    print(f"FAIL: {len(errors)} violation(s)")
    sys.exit(1)
print(f"OK: {len(list(WF.glob('*.yml')))} workflows; every credential is read only inside its environment")
