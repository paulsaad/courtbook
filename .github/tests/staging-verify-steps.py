#!/usr/bin/env python3
"""Which staging-db.yml steps each action runs (Paul, 29 Nov: one approval per migration).

Evaluates every step's `if:` for each action, the way GitHub would before any step fails, and pins:
  - apply runs the migration step, then api, smoke and cancel, in that file order, ONLY when nothing on the branch is
    still pending afterwards (4 Dec: the branch's checks expect the whole branch); after an intermediate step they are
    skipped; and the "After apply, a check failed" note only when the apply step itself succeeded;
  - verify runs api, smoke and cancel and never the migration, undo, tester or any account change;
  - smoke, cancel and api alone are unchanged;
  - nothing changes the database's schema outside apply and the two undo actions;
  - deployed_accept tests the deployed site only: no build, no migration, no other check.
Static: never connects to anything.
"""
import re
import sys

import yaml

W = yaml.safe_load(open(".github/workflows/staging-db.yml"))
STEPS = W["jobs"]["staging"]["steps"]
ACTIONS = W[True]["workflow_dispatch"]["inputs"]["action"]["options"] if True in W else W["on"]["workflow_dispatch"]["inputs"]["action"]["options"]


def runs(step, action, apply_ok=True, failed=False, complete=True):
    cond = step.get("if")
    if cond is None:
        return not failed
    c = str(cond)
    c = c.replace("inputs.action", repr(action))
    c = c.replace("steps.apply.outcome == 'success'", repr(apply_ok))
    c = c.replace("steps.complete.outputs.complete == 'true'", repr(apply_ok and complete))
    # the endpoint and CA gates (the job's first steps, review of #492/#493): this map is of runs where both passed
    c = c.replace("steps.target.outputs.ok == 'true'", "True").replace("steps.ca.outputs.ok == 'true'", "True")
    # the stage attestation (#412 brought forward, 15 Dec): modelled as having run
    c = c.replace("steps.attest.outcome != 'skipped'", "True")
    explicit = bool(re.search(r"\b(always|failure|success|cancelled)\(\)", c))
    c = c.replace("always()", "True").replace("failure()", repr(failed)).replace("success()", repr(not failed))
    c = c.replace("cancelled()", "False").replace("&&", " and ").replace("||", " or ").replace("!", " not ")
    c = c.replace(" not =", "!=")
    value = eval(c, {"__builtins__": {}}, {"True": True, "False": False, "startsWith": lambda a, b: a.startswith(b)})
    return value if explicit else (value and not failed)


def names(action, **kw):
    return [s.get("name") or s.get("uses") for s in STEPS if runs(s, action, **kw)]


fails = 0


def check(label, ok):
    global fails
    print(("ok    " if ok else "FAIL  ") + label)
    fails += 0 if ok else 1


APPLY = "Apply exactly the migrations named"
API = "Checks through Supabase's API and the payment route (api)"
SMOKE = "Booking-protection checks on staging"
CANCEL = "Cancellation and refunds (cancel)"
NOTE = "After apply, a check failed"
WRITERS = {APPLY, "Undo ONE of 0101, 0100, 0099 (newest first), one transaction (undo_0099_0101)",
           "Undo 0093 (pilot), one transaction (pilot_0093_rollback)"}
ACCOUNT_OR_DATA = {"Paul's sign-in for the staging app (tester)", "Make one account the staging moderator (m3_moderator_grant)",
                   "Put the demo club back to its seeded payment mode (reset_demo)", "Demo club at the desk only (demo_at_desk)",
                   "Hide demo clubs on staging (m7_demo_hidden_on)", "Show demo clubs on staging again (m7_demo_hidden_off)",
                   "Temporary M3 test games (m3_test_games)", "One shared temporary test game (m3_test_games_shared)",
                   "Remove the temporary M3 test games (m3_test_games_cleanup)"}

check("verify is an action", "verify" in ACTIONS)
a = names("apply")
check("apply: migration, then api, smoke, cancel, in that order",
      all(x in a for x in (APPLY, API, SMOKE, CANCEL)) and a.index(APPLY) < a.index(API) < a.index(SMOKE) < a.index(CANCEL))
check("apply: no other writer, no account or demo change", not (set(a) - {APPLY}) & (WRITERS | ACCOUNT_OR_DATA))
check("apply, migration step failed: no checks run after it, and no 'already applied' note",
      not {API, SMOKE, CANCEL, NOTE} & set(names("apply", apply_ok=False, failed=True)))
check("apply, a check after it failed: the 'already applied' note runs", NOTE in names("apply", apply_ok=True, failed=True))
check("apply, everything passed: no failure note", NOTE not in a)
ai = names("apply", complete=False)
check("apply of an intermediate step (branch migrations still pending): the migration runs, api, smoke and cancel do not",
      APPLY in ai and not {API, SMOKE, CANCEL, "Build this branch's web app against staging (api)"} & set(ai))
check("apply: the completeness step runs after the migration step", "Is the database now complete for this branch (apply)" in a
      and a.index(APPLY) < a.index("Is the database now complete for this branch (apply)") < a.index(API))
v = names("verify")
check("verify: api, smoke and cancel", all(x in v for x in (API, SMOKE, CANCEL)))
check("verify: never a migration, an undo, or an account or demo change", not set(v) & (WRITERS | ACCOUNT_OR_DATA))
check("verify needs confirm_ref (the api credential step compares it)",
      "API credentials are staging's (api)" in v)
for one, step in (("smoke", SMOKE), ("cancel", CANCEL), ("api", API)):
    n = names(one)
    check(f"{one} alone: only its own checks, as before", step in n and not ({API, SMOKE, CANCEL} - {step}) & set(n) and APPLY not in n)
others = [act for act in ACTIONS if act not in ("apply", "undo_0099_0101", "pilot_0093_rollback") and set(names(act)) & WRITERS]
check("only apply and the two undo actions change the schema" + (f" (also: {', '.join(others)})" if others else ""),
      not others and APPLY in names("apply"))
DEPLOYED = "Deployed website acceptance on staging (deployed_accept)"
d = names("deployed_accept")
check("deployed_accept: its acceptance step, after the API credential check (confirm_ref), and nothing that builds a website",
      DEPLOYED in d and "API credentials are staging's (api)" in d and d.index("API credentials are staging's (api)") < d.index(DEPLOYED)
      and not any("Build this branch" in x for x in d))
check("deployed_accept: never a migration, an undo, an account or demo change, or the other checks",
      not set(d) & (WRITERS | ACCOUNT_OR_DATA | {API, SMOKE, CANCEL}))
step_d = next(x for x in W["jobs"]["staging"]["steps"] if x.get("name") == DEPLOYED)
check("deployed_accept: a declared known gap is limited to phone_in_use, checked before anything runs",
      "grep -qE '^(phone_in_use)?$'" in step_d["run"] and step_d["run"].index("KNOWN_GAPS") < step_d["run"].index("npm ci")
      and step_d["env"].get("KNOWN_GAPS") == "${{ inputs.known_gaps }}")
check("deployed_accept runs only for its own action", all(DEPLOYED not in names(a) for a in ACTIONS if a != "deployed_accept"))
# where the credentials may be read is pinned by credential-environments.py (G1/G2); here only that every check above
# runs inside the one job that waits for the staging-db approval
check("every step above is in the one job behind the staging-db approval", W["jobs"]["staging"].get("environment") == "staging-db")

# stage attestation (#412 brought forward, 15 Dec)
ATTEST = "Stage attestation (read only, every run that connected)"
check("stage attestation: runs for EVERY action once both connection gates passed, also when an earlier step failed",
      all(ATTEST in names(act) and ATTEST in names(act, failed=True) and ATTEST in names(act, apply_ok=False, failed=True) for act in ACTIONS))
check("stage attestation: its result (even a failed read) is kept for every action", all("Keep the stage attestation" in names(act, failed=True) for act in ACTIONS))
check("stage_attest is an action, and it runs no writer, no account or demo change and no other check",
      "stage_attest" in ACTIONS and not set(names("stage_attest")) & (WRITERS | ACCOUNT_OR_DATA | {API, SMOKE, CANCEL}))
check("the run's title says the action and the migrations (for people and the history reader; never stage evidence)",
      W.get("run-name") == "Staging database: ${{ inputs.action }} ${{ inputs.migrations }}")
_names = [s.get("name") for s in STEPS]
check("the attestation comes after every step that can change the database, right before Report",
      _names.index(ATTEST) > max(_names.index(n) for n in WRITERS | ACCOUNT_OR_DATA if n in _names) and _names[-1] == "Report")

print(f"{'PASS' if fails == 0 else 'FAILED'}: {fails} failure(s)")
sys.exit(1 if fails else 0)
