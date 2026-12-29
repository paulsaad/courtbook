#!/usr/bin/env python3
"""WS9 (24 Dec): two build safeguards of mobile-build.yml, checked statically.
  B1 one cloud build at a time per signing identity and platform: a top-level concurrency group whose key separates
     staging from the live package (live, pilot, closedtest share one key and one build-number counter) and the
     platform, and never cancels a running build
  B2 the live package's Android key is pinned before a build: the credentials step runs eas-credentials-check.mjs with
     the app name, and the pinned certificate is the Play upload key Paul confirmed on 22 Dec
Negative controls are run on copies, so a removed or loosened safeguard fails this test."""
import re, sys, yaml, copy
WF = ".github/workflows/mobile-build.yml"; SCRIPT = ".github/scripts/eas-credentials-check.mjs"
EXPECTED = "B6207E4832B5279284C41B7FF410CFA01ADDAF49D048A1DBE0B48A66963BDAED"

def b1(doc):
    c = doc.get("concurrency") or {}
    g = str(c.get("group", ""))
    return (c.get("cancel-in-progress") is False and "inputs.platform" in g
            and "inputs.app == 'staging'" in g and "'live-package'" in g)

def b2(wf_text, script_text):
    step = re.search(r"eas-credentials-check\.mjs \"\$BUNDLE\" \"\$\{\{ inputs\.platform \}\}\" \"\$\{\{ inputs\.app \}\}\"", wf_text)
    pin = re.search(r'LIVE_UPLOAD_SHA256 = "([0-9A-F]{64})"', script_text)
    scope = '["live", "pilot", "closedtest"].includes(appName) && got !== LIVE_UPLOAD_SHA256' in script_text
    return bool(step and pin and pin.group(1) == EXPECTED and scope)

text = open(WF).read(); doc = yaml.safe_load(text); script = open(SCRIPT).read()
fails = 0
def ok(name, cond):
    global fails
    print(("ok   " if cond else "FAIL ") + name); fails += 0 if cond else 1
ok("B1 one build per identity and platform, never cancelling a running one", b1(doc))
ok("B2 the live package's Android key pinned to the Play upload key before a build", b2(text, script))
d = copy.deepcopy(doc); d.pop("concurrency", None); ok("control: B1 without concurrency fails", not b1(d))
d = copy.deepcopy(doc); d["concurrency"]["cancel-in-progress"] = True; ok("control: B1 cancelling a running build fails", not b1(d))
d = copy.deepcopy(doc); d["concurrency"]["group"] = "mobile-build-${{ inputs.platform }}"; ok("control: B1 one group for both identities fails", not b1(d))
ok("control: B2 with another pinned key fails", not b2(text, script.replace(EXPECTED, "A" * 64)))
ok("control: B2 without the app name fails", not b2(text.replace('"${{ inputs.platform }}" "${{ inputs.app }}"', '"${{ inputs.platform }}"'), script))
print(f"build safeguards: {7 - fails} ok, {fails} failed"); sys.exit(1 if fails else 0)
