#!/usr/bin/env python3
"""G1/G2: every credential is read only by a job in the GitHub environment that holds it.

Static check of .github/workflows/*.yml (reads files only; runs nothing, needs no secret).
Exit 0 when every rule holds, 1 with one line per violation otherwise.

  python3 .github/tests/credential-environments.py [workflows-dir]
"""
import pathlib, re, sys
import yaml

WF = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".github/workflows")
EAS_EXPR = "${{ inputs.app == 'staging' && 'eas' || 'eas-live' }}"
# closed test (16 Dec): the build workflow also sends the closedtest app to the staging settings' environment "eas"
EAS_EXPR_BUILD = "${{ (inputs.app == 'staging' || inputs.app == 'closedtest') && 'eas' || 'eas-live' }}"
BACKUP_EXPR_PARTS = ("'live-backup'", "'staging-backup'")

# secret -> environments (exact `environment:` values) allowed to read its value
EAS = {"EXPO_TOKEN", "SENTRY_AUTH_TOKEN"}
STAGING_DB = {"STAGING_DB_URL", "STAGING_SERVICE_ROLE_KEY", "STAGING_TESTER_PASSWORD",
              "STAGING_DEVICE_PASSWORD",   # device fixtures (#378): the five fixture sign-ins, staging-db environment only
              "STAGING_REVIEWER_PASSWORD"}   # demo-093 (19 Dec): the store reviewers' sign-ins, staging-db environment only
ALLOWED = {name: {EAS_EXPR, EAS_EXPR_BUILD} for name in EAS}
ALLOWED.update({name: {"staging-db"} for name in STAGING_DB})
ALLOWED["STAGING_DB_URL"].add("BACKUP")          # db-backup: staging-backup (its own copy)
for name in ("LIVE_DB_URL", "BACKUP_PASSPHRASE"):
    ALLOWED[name] = {"BACKUP"}
ALLOWED["STAGING_BACKUP_PASSPHRASE"] = {"BACKUP"}  # db-backup: a kept staging backup (staging-backup environment, 4 Dec)
# hosted-restore-rehearsal.yml (30 Dec): the backup environments, chosen by whose backup is restored, in that one manual job; the
# throwaway project's address is stored nowhere else. Held to that job below.
ALLOWED["RESTORE_TARGET_DB_URL"] = {"BACKUP"}
RESTORE_FILE, RESTORE_IF = "hosted-restore-rehearsal.yml", "github.event_name == 'workflow_dispatch' && inputs.mode == 'hosted'"
ALLOWED["LIVE_DB_URL"].add("live-db")             # live-db.yml: the live rollout (main only, Paul approves)
for name in ("CRON_SECRET", "CRON_SECRET_STAGING", "VERCEL_BYPASS_STAGING", "DELETION_RETRY_URL_STAGING"):
    ALLOWED[name] = {"staging-deletion-retry"}
# The staging website's automation bypass also opens the deployed site for staging-db's deployed_accept (2 Dec): it
# passes Vercel's login wall for the staging address only; it is no database or API credential.
ALLOWED["VERCEL_BYPASS_STAGING"] = {"staging-deletion-retry", "staging-db"}
# production's automation bypass (30 Dec): passes Vercel's login wall during the launch, nothing else; deleted when the site opens
ALLOWED["VERCEL_BYPASS_LIVE"] = {"live-db"}
for name in ("AUTH_MONITOR_HEALTHCHECKS", "AUTH_MONITOR_LOGS_TOKEN", "AUTH_MONITOR_SENTRY_CRONS"):
    ALLOWED[name] = {"auth-monitor"}
PUBLIC = {"STAGING_SUPABASE_URL", "STAGING_ANON_KEY", "SENTRY_DSN", "GITHUB_TOKEN"}  # stay repository-level
GUARD_JOBS = {"target": ("eas-target", EAS), "placement": ("placement", STAGING_DB),
              "live-guard": ("live-placement", {"LIVE_DB_URL"})}
# db-url-check.yml: the read-only test of STAGING_DB_URL in an environment. Its check job names the
# environment chosen by hand and must work while a repository copy still exists, so it has no
# placement guard; instead it is held to exactly this shape (see the rules below).
DBCHECK_FILE, DBCHECK_EXPR, DBCHECK_ENVS = "db-url-check.yml", "${{ inputs.environment }}", {"staging-db", "staging-backup"}
DBCHECK_RUN = "python3 -I .github/scripts/db-url-check.py"
# credential-check.yml: the read-only test of the other environment credentials, same reason (it must run
# while repository copies exist). Held to this exact shape: job -> environment, condition, secrets, and the
# only steps allowed to receive a secret (command -> exact env keys).
CREDCHECK_FILE, CREDCHECK_ENVS = "credential-check.yml", {"eas", "eas-live", "staging-db"}
_CC = "python3 -I .github/scripts/credential-check.py "
CREDCHECK_JOBS = {
    "expo": {"env": "${{ inputs.environment }}",
             "if": "inputs.environment == 'eas' || inputs.environment == 'eas-live'",
             "steps": {_CC + "expo": {"EXPO_TOKEN": "EXPO_TOKEN", "ENV_NAME": None},
                       _CC + "sentry": {"SENTRY_AUTH_TOKEN": "SENTRY_AUTH_TOKEN", "ENV_NAME": None}}},
    "staging": {"env": "staging-db", "if": "inputs.environment == 'staging-db'",
                "steps": {_CC + "service-key": {"SERVICE_KEY": "STAGING_SERVICE_ROLE_KEY", "ENV_NAME": None},
                          _CC + "tester-password": {"TESTER_PASSWORD": "STAGING_TESTER_PASSWORD",
                                                    "DB_URL": "STAGING_DB_URL", "ENV_NAME": None}}},
}


def check_credcheck(name, doc, jobs, trig):
    inputs = ((doc.get("on", doc.get(True)) or {}).get("workflow_dispatch") or {}).get("inputs") or {}
    opts = set((inputs.get("environment") or {}).get("options") or [])
    if not opts or not opts <= CREDCHECK_ENVS:
        err(name, "-", f"environment choices must be within {sorted(CREDCHECK_ENVS)} (got {sorted(opts)})")
    if trig != {"workflow_dispatch"}:
        err(name, "-", f"must be manual only (triggers: {sorted(trig)})")
    if doc.get("permissions") != {}:
        err(name, "-", "workflow permissions must be {}")
    for jname, job in jobs.items():
        if jname == "context":
            if env_of(job) is not None:
                err(name, jname, "context job must name no environment")
            for m in REF.finditer(yaml.safe_dump(job, width=10_000)):
                if not m.group(2):
                    err(name, jname, f"context job reads the value of {m.group(1)}")
            continue
        spec = CREDCHECK_JOBS.get(jname)
        body = yaml.safe_dump(job, width=10_000)
        if spec is None:
            if "secrets." in body:
                err(name, jname, "only the expo and staging jobs of credential-check.yml may read secrets")
            continue
        if env_of(job) != spec["env"]:
            err(name, jname, f"environment must be {spec['env']}")
        if str(job.get("if", "")).strip() != spec["if"]:
            err(name, jname, f"condition must be exactly: {spec['if']}")
        if (job.get("permissions") or {}) != {"contents": "read"}:
            err(name, jname, "job permissions must be contents: read")
        for s in job.get("steps", []):
            sb = yaml.safe_dump(s, width=10_000)
            if "secrets." not in sb:
                continue
            want = spec["steps"].get(s.get("run"))
            got = {k: (m.group(1) if (m := re.fullmatch(r"\$\{\{ secrets\.([A-Z0-9_]+) \}\}", str(v))) else None)
                   for k, v in (s.get("env") or {}).items()}
            if want is None or got != want or any(k in sb for k in ("secrets.GITHUB_TOKEN",)):
                err(name, jname, f"step {s.get('name')!r}: only the listed credential-check commands may receive "
                                 "secrets, each with exactly its own credential")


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
    if name == "club-media-backup.yml" and trig != {"workflow_dispatch"}:
        err(name, "-", "manual only")
    if name == CREDCHECK_FILE:
        check_credcheck(name, doc, jobs, trig)
    for jname, job in jobs.items():
        body = yaml.safe_dump(job, width=10_000)
        env = env_of(job)
        needs = job.get("needs", [])
        needs = [needs] if isinstance(needs, str) else list(needs)
        used = set()
        for m in REF.finditer(body):
            secret, presence = m.group(1), m.group(2)
            if presence:
                context_ok = jname == "context" and ((name == DBCHECK_FILE and secret == "STAGING_DB_URL") or
                                                     (name == CREDCHECK_FILE and secret in EAS | STAGING_DB))
                if env is not None or (jname not in GUARD_JOBS and not context_ok):
                    err(name, jname, f"presence check of {secret} outside a guard job without environment")
                continue
            used.add(secret)
            if name == CREDCHECK_FILE:
                continue                 # held to its exact shape by check_credcheck()
            if secret in PUBLIC:
                continue
            if secret not in ALLOWED:
                err(name, jname, f"secret {secret} is not classified (add it to an environment or to PUBLIC)")
            elif env == DBCHECK_EXPR:
                if name != DBCHECK_FILE or secret != "STAGING_DB_URL":
                    err(name, jname, f"reads {secret} in a hand-chosen environment (only {DBCHECK_FILE} may, and only STAGING_DB_URL)")
            elif env not in ALLOWED[secret]:
                err(name, jname, f"reads {secret} in environment {env!r}; allowed: {sorted(ALLOWED[secret])}")
        if name == RESTORE_FILE and env is not None and (env != "BACKUP" or jname != "hosted" or job.get("if") != RESTORE_IF):
            err(name, jname, f"only {RESTORE_FILE}'s hosted job, started by hand, may enter a backup environment")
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
            gated = ((guard == "target" and env in (EAS_EXPR, EAS_EXPR_BUILD)) or (guard == "placement" and env == "staging-db")
                     or (guard == "live-guard" and env == "live-db")) and name != CREDCHECK_FILE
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
        # Expo jobs: app input is exactly live|staging (or live|pilot|staging); anything but staging → eas-live; in-job target check before any build/publish
        if env in (EAS_EXPR, EAS_EXPR_BUILD):
            opts = (((doc.get("on", doc.get(True)) or {}).get("workflow_dispatch") or {}).get("inputs") or {}).get("app", {}).get("options")
            # pilot (#85) is the live app's Play build: same package and live database, so it maps to eas-live too
            want_opts = (["closedtest", "live", "pilot", "staging"],) if env == EAS_EXPR_BUILD else (["live", "staging"], ["live", "pilot", "staging"])
            if sorted(opts or []) not in want_opts:
                err(name, jname, f"app input options must be exactly {want_opts} for environment {env} (got {opts})")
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
                    if steps[chk[0]].get("env", {}).get("TARGET_ENV") != env:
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
