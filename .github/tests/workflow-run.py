#!/usr/bin/env python3
"""Runs a workflow_dispatch workflow's jobs LOCALLY, in the order and under the conditions GitHub would: jobs in
`needs` order, each job's steps from the YAML in order, every `if:` evaluated (implicit success(), always(),
failure(), steps.<id>.outcome / outputs, needs.<job>.outputs), `${{ }}` expressions in env, GITHUB_ENV and
GITHUB_OUTPUT honoured, `run:` steps executed with `bash -e` in the checkout, `uses:` steps skipped (the checkout is the
current directory). Used by the staging rehearsal to test the WHOLE staging-db.yml run, not one extracted step
(review of #492/#493: "tests must cover the workflow's actual step ordering").

  python3 .github/tests/workflow-run.py <workflow.yml> --report <file.json> [--input k=v]... [--secret K=V]...
         [--env-secret <environment>:K=V]...
         [--env K=V]...        (the runner's own environment for every step: PATH, GITHUB_API_URL, test plumbing)
         [--github k=v]...     (github.<k>: sha, ref_name, repository, token, run_id, run_number, run_attempt)
         [--artifacts <dir>]   (actions/upload-artifact steps copy their path to <dir>/<name>; without it they are skipped)
         [--var K=V]...        (vars.<K>, repository variables)
         [--interpolate-run]   (expand ${{ }} inside run: scripts as GitHub does before the shell sees them; opt-in, so
                                the staging rehearsal's runs are unchanged. Aux, 15 Dec, for the whole mobile-build.yml)
  Also as on GitHub (no effect on staging-db.yml, which has none of them): workflow_dispatch inputs of type boolean are
  booleans; a step's working-directory, or the job's defaults.run.working-directory, is the step's directory; a job's
  environment: may be an expression.

Prints each step as it runs (ran/skipped, outcome) and writes a JSON report: jobs, steps (name, id, ran, outcome),
outputs. Exit 0 when every job succeeded, 1 otherwise. Never reads the caller's environment beyond HOME and LANG.
Supported expressions: the ones staging-db.yml uses (==, !=, &&, ||, !, parentheses, string literals, inputs.*,
secrets.*, github.*, steps.*, needs.*, always(), success(), failure(), cancelled(), startsWith(), contains()).
"""
import json
import os
import re
import subprocess
import sys
import tempfile

import yaml


def parse_kv(items):
    out = {}
    for it in items:
        k, _, v = it.partition("=")
        out[k] = v
    return out


args = sys.argv[1:]
wf_path = args[0]
opts = {"--input": [], "--secret": [], "--env-secret": [], "--env": [], "--github": [], "--var": []}
report_path = None
artifacts_dir = None
interpolate_run = False
i = 1
while i < len(args):
    if args[i] == "--interpolate-run":
        interpolate_run = True
        i += 1
        continue
    if args[i] == "--report":
        report_path = args[i + 1]
    elif args[i] == "--artifacts":
        artifacts_dir = args[i + 1]
    else:
        opts[args[i]].append(args[i + 1])
    i += 2
INPUTS, SECRETS, BASE, GH, VARS = (parse_kv(opts[k]) for k in ("--input", "--secret", "--env", "--github", "--var"))
# an environment's secrets are readable only by a job that names that environment (as on GitHub)
ENV_SECRETS = {}
for it in opts["--env-secret"]:
    envname, _, kv = it.partition(":")
    ENV_SECRETS.setdefault(envname, {}).update(parse_kv([kv]))
W = yaml.safe_load(open(wf_path))
ON = W.get("on", W.get(True))
for name, spec in (ON.get("workflow_dispatch") or {}).get("inputs", {}).items():
    INPUTS.setdefault(name, "" if spec.get("default") is None else str(spec.get("default")))
    if spec.get("type") == "boolean":   # a boolean input is a boolean in expressions (`!inputs.x`), as on GitHub
        INPUTS[name] = str(INPUTS[name]).lower() == "true"
WORKSPACE = os.getcwd()
GITHUB = {"workspace": WORKSPACE, "sha": "0" * 40, "ref_name": "rehearsal", "ref": "refs/heads/rehearsal",
          "repository": "o/r", "token": "rehearsal-token", "event_name": "workflow_dispatch",
          "run_id": "1000001", "run_number": "1", "run_attempt": "1"}
GITHUB.update(GH)

# ---- expressions ------------------------------------------------------------------------------------------------
TOKEN = re.compile(r"\s*(?:(?P<str>'(?:[^']|'')*')|(?P<op>==|!=|&&|\|\||!|\(|\)|,)|(?P<num>\d+)|(?P<id>[A-Za-z_][\w.-]*))")


def tokenize(expr):
    pos, out = 0, []
    expr = expr.strip()
    while pos < len(expr):
        m = TOKEN.match(expr, pos)
        if not m or m.end() == pos:
            raise ValueError(f"cannot read expression at: {expr[pos:]!r}")
        pos = m.end()
        kind = m.lastgroup
        out.append((kind, m.group(kind)))
    return out


class Ctx:
    def __init__(self, steps=None, needs=None, failed=False, environment=None):
        self.steps, self.needs, self.failed, self.environment = steps or {}, needs or {}, failed, environment

    def lookup(self, name):
        parts = name.split(".")
        root = parts[0]
        if root == "inputs":
            return INPUTS.get(parts[1], "")
        if root == "secrets":
            return {**SECRETS, **ENV_SECRETS.get(self.environment, {})}.get(parts[1], "")
        if root == "github":
            return GITHUB.get(parts[1], "")
        if root == "vars":
            return VARS.get(parts[1], "")
        if root == "runner":
            return {"temp": RUNNER_TEMP, "os": "Linux"}.get(parts[1], "")
        if root == "steps":
            st = self.steps.get(parts[1])
            if st is None:
                return ""
            if parts[2] == "outputs":
                return st["outputs"].get(parts[3], "")
            return st.get(parts[2], "")
        if root == "needs":
            nd = self.needs.get(parts[1])
            if nd is None:
                return ""
            if parts[2] == "outputs":
                return nd["outputs"].get(parts[3], "")
            return nd.get(parts[2], "")
        if name in ("true", "false"):
            return name == "true"
        if name == "null":
            return None
        raise ValueError(f"unknown name {name}")


def evaluate(expr, ctx):
    toks = tokenize(expr)
    pos = [0]
    used_status = [False]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else (None, None)

    def take(v=None):
        t = toks[pos[0]]
        if v is not None and t[1] != v:
            raise ValueError(f"expected {v}, got {t[1]}")
        pos[0] += 1
        return t

    def primary():
        kind, v = peek()
        if v == "(":
            take("(")
            r = or_()
            take(")")
            return r
        if v == "!":
            take("!")
            return not truthy(primary())
        if kind == "str":
            take()
            return v[1:-1].replace("''", "'")
        if kind == "num":
            take()
            return int(v)
        if kind == "id":
            take()
            if peek()[1] == "(":
                take("(")
                a = []
                while peek()[1] != ")":
                    a.append(or_())
                    if peek()[1] == ",":
                        take(",")
                take(")")
                f = v.lower()
                if f in ("always", "success", "failure", "cancelled"):
                    used_status[0] = True
                    return {"always": True, "success": not ctx.failed, "failure": ctx.failed, "cancelled": False}[f]
                if f == "startswith":
                    return str(a[0]).lower().startswith(str(a[1]).lower())
                if f == "contains":
                    return str(a[1]).lower() in str(a[0]).lower()
                raise ValueError(f"unknown function {v}")
            return ctx.lookup(v)
        raise ValueError(f"unexpected {v!r} in {expr!r}")

    def cmp_():
        left = primary()
        while peek()[1] in ("==", "!="):
            op = take()[1]
            right = primary()
            eq = (str(left).lower() == str(right).lower()) if isinstance(left, str) and isinstance(right, str) else left == right
            left = eq if op == "==" else not eq
        return left

    def and_():
        left = cmp_()
        while peek()[1] == "&&":
            take()
            right = cmp_()
            left = right if truthy(left) else left
        return left

    def or_():
        left = and_()
        while peek()[1] == "||":
            take()
            right = and_()
            left = left if truthy(left) else right
        return left

    r = or_()
    if pos[0] != len(toks):
        raise ValueError(f"trailing tokens in {expr!r}")
    return r, used_status[0]


def truthy(v):
    return bool(v) and v != 0


def condition(cond, ctx):
    if cond is None:
        return not ctx.failed
    c = str(cond).strip()
    if c.startswith("${{") and c.endswith("}}"):
        c = c[3:-2]
    v, status = evaluate(c, ctx)
    return truthy(v) if status else (not ctx.failed and truthy(v))


def interpolate(value, ctx):
    def one(m):
        v, _ = evaluate(m.group(1), ctx)
        if v is True:
            return "true"
        if v is False:
            return "false"
        return "" if v is None else str(v)
    return re.sub(r"\$\{\{(.*?)\}\}", one, str(value))


def read_kv_file(path):
    out, lines = {}, open(path).read().split("\n")
    i = 0
    while i < len(lines):
        line = lines[i]
        m = re.match(r"^([^=<]+)<<(.+)$", line)
        if m:
            k, delim, buf = m.group(1), m.group(2), []
            i += 1
            while i < len(lines) and lines[i] != delim:
                buf.append(lines[i])
                i += 1
            out[k] = "\n".join(buf)
        elif "=" in line:
            k, _, v = line.partition("=")
            out[k] = v
        i += 1
    return out


# ---- jobs ---------------------------------------------------------------------------------------------------------
order, seen = [], set()


def visit(name):
    if name in seen:
        return
    needs = W["jobs"][name].get("needs") or []
    for n in ([needs] if isinstance(needs, str) else needs):
        visit(n)
    seen.add(name)
    order.append(name)


for jn in W["jobs"]:
    visit(jn)

report = {"jobs": {}}
done = {}
tmp = tempfile.mkdtemp(prefix="wfrun.")
RUNNER_TEMP = os.path.join(tmp, "runner-temp")
os.makedirs(RUNNER_TEMP)
for jn in order:
    job = W["jobs"][jn]
    needs = job.get("needs") or []
    needs = [needs] if isinstance(needs, str) else needs
    envname = job.get("environment")
    envname = envname.get("name") if isinstance(envname, dict) else envname
    if isinstance(envname, str) and "${{" in envname:
        envname = interpolate(envname, Ctx(needs=done))
    jctx = Ctx(needs=done, environment=envname)
    upstream_failed = any(done[n]["result"] != "success" for n in needs)
    jctx.failed = upstream_failed
    if not condition(job.get("if"), jctx):
        done[jn] = {"result": "skipped", "outputs": {}}
        report["jobs"][jn] = {"result": "skipped", "steps": []}
        print(f"== job {jn}: skipped")
        continue
    print(f"== job {jn}")
    steps, failed, rows = {}, False, []
    genv = {}
    job_env = {k: interpolate(v, Ctx(needs=done, environment=envname)) for k, v in (job.get("env") or {}).items()}
    for n, st in enumerate(job["steps"]):
        name = st.get("name") or st.get("uses") or f"step {n}"
        ctx = Ctx(steps=steps, needs=done, failed=failed, environment=envname)
        run_it = condition(st.get("if"), ctx)
        sid = st.get("id") or f"__{n}"
        if not run_it:
            steps[sid] = {"outcome": "skipped", "conclusion": "skipped", "outputs": {}}
            rows.append({"name": name, "id": st.get("id"), "ran": False, "outcome": "skipped"})
            print(f"   -- skipped  {name}")
            continue
        if "uses" in st and st["uses"].startswith("actions/upload-artifact") and artifacts_dir:
            w_ = {k: interpolate(v, ctx) for k, v in (st.get("with") or {}).items()}
            src, dst = w_.get("path", ""), os.path.join(artifacts_dir, w_.get("name", "artifact"))
            if os.path.isfile(src):
                os.makedirs(dst, exist_ok=True)
                import shutil
                shutil.copy(src, dst)
                outcome = "success"
            else:
                outcome = "failure" if w_.get("if-no-files-found", "warn") == "error" else "success"
            steps[sid] = {"outcome": outcome, "conclusion": outcome, "outputs": {}}
            rows.append({"name": name, "id": st.get("id"), "ran": True, "outcome": outcome, "artifact": w_.get("name")})
            print(f"   -- {outcome:8} {name} (artifact {w_.get('name')})")
            if outcome != "success":
                failed = True
            continue
        if "uses" in st:
            steps[sid] = {"outcome": "success", "conclusion": "success", "outputs": {}}
            rows.append({"name": name, "id": st.get("id"), "ran": False, "outcome": "uses (not run here)"})
            print(f"   -- uses     {name}")
            continue
        out_f, env_f, sum_f, script = (os.path.join(tmp, f"{jn}.{n}.{x}") for x in ("out", "env", "summary", "sh"))
        for f in (out_f, env_f, sum_f):
            open(f, "w").close()
        open(script, "w").write(interpolate(st["run"], ctx) if interpolate_run else st["run"])
        wd = st.get("working-directory") or ((job.get("defaults") or {}).get("run") or {}).get("working-directory") or "."
        cwd = os.path.normpath(os.path.join(WORKSPACE, interpolate(wd, ctx)))
        env = {"HOME": os.environ.get("HOME", "/tmp"), "LANG": os.environ.get("LANG", "C.UTF-8"), "CI": "true",
               "GITHUB_ACTIONS": "true", "GITHUB_WORKSPACE": WORKSPACE, "GITHUB_SHA": GITHUB["sha"],
               "GITHUB_REF": GITHUB["ref"], "GITHUB_REF_NAME": GITHUB["ref_name"], "GITHUB_REPOSITORY": GITHUB["repository"],
               "RUNNER_TEMP": RUNNER_TEMP, "GITHUB_RUN_ID": GITHUB["run_id"], "GITHUB_RUN_NUMBER": GITHUB["run_number"],
               "GITHUB_RUN_ATTEMPT": GITHUB["run_attempt"], "GITHUB_OUTPUT": out_f, "GITHUB_ENV": env_f, "GITHUB_STEP_SUMMARY": sum_f}
        env.update(BASE)
        env.update(job_env)
        env.update(genv)
        env.update({k: interpolate(v, ctx) for k, v in (st.get("env") or {}).items()})
        p = subprocess.run(["bash", "-e", script], cwd=cwd, env=env)
        outcome = "success" if p.returncode == 0 else "failure"
        genv.update(read_kv_file(env_f))
        steps[sid] = {"outcome": outcome, "conclusion": outcome, "outputs": read_kv_file(out_f)}
        rows.append({"name": name, "id": st.get("id"), "ran": True, "outcome": outcome})
        print(f"   -- {outcome:8} {name}")
        if outcome != "success" and not st.get("continue-on-error"):
            failed = True
    outputs = {k: interpolate(v, Ctx(steps=steps, needs=done, environment=envname)) for k, v in (job.get("outputs") or {}).items()}
    result = "failure" if failed else "success"
    done[jn] = {"result": result, "outputs": outputs}
    report["jobs"][jn] = {"result": result, "steps": rows, "outputs": outputs}
    print(f"== job {jn}: {result}")
if report_path:
    json.dump(report, open(report_path, "w"), indent=1)
sys.exit(0 if all(j["result"] in ("success", "skipped") for j in report["jobs"].values()) else 1)
