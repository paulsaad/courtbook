#!/usr/bin/env bash
# Independent negative controls for the release gates (Aux, 15 Dec, WS2). Creates throwaway commits in a scratch
# worktree (never pushed, removed at the end) and asserts that each planted defect is REFUSED by the named gates:
#   ED expected-delta.sh (delta review against P12)   RV release-verify.sh (exact identities, contract)
#   PF post-freeze-check.sh (frozen -> build)         FP schema-fingerprint.sh (database built from the files)
# and that the two genuine states PASS. A control "passes" only if EVERY named gate refuses it.
#   bash scripts/release/release-gate-controls.sh [--with-fp]
set -u
cd "$(git rev-parse --show-toplevel)"; TOP=$PWD; FROZEN=$(git rev-parse HEAD)
W=$(mktemp -d); trap 'cd "$TOP"; git worktree remove --force "$W" >/dev/null 2>&1; rm -rf "$W"' EXIT
git worktree add -q --detach "$W" "$FROZEN"
c() { git -C "$W" -c user.name=controls -c user.email=controls@local commit -q --allow-empty -am "$1 [no-deploy]" >/dev/null; git -C "$W" add -A; git -C "$W" -c user.name=controls -c user.email=controls@local commit -q --amend --no-edit >/dev/null; git -C "$W" rev-parse HEAD; }
# the genuine numbered state, built the way the promotion builds it
# (15 Dec, integration: with Main's promote_090.sh in the frozen tree, the genuine promotion is that script, which also
#  updates release_set.sh, exactly as post-freeze-check.sh recomputes it; otherwise the 14 git mv's)
( cd "$W"; if [ -f supabase/tools/promotion/promote_090.sh ]; then bash supabase/tools/promotion/promote_090.sh promote >/dev/null; else
  python3 -c "import json;[print(f['draft'],f['migration']) for f in json.load(open('mobile/release/requirements.json'))['backend']['stage']['reviewed']['files']]" | while read -r d m; do git mv "$d" "$m"; done; fi
  node mobile/scripts/release/number-stage.mjs >/dev/null
  # stage record 4 (docs/release/STAGE-ATTESTATION-090.md §2), with a well-formed stand-in run ID and digest
  D=.github/tests/website-stage-compat/deployed-stages.txt; cp "$D" "$D.frozen"; ls supabase/migrations | python3 -I "$TOP/scripts/release/stage-record.py" expected "$D.frozen" - 49999999999 "$(printf 'ab%.0s' $(seq 32))" > "$D"; rm "$D.frozen" )
NUM=$(c "numbered state")
gate() { # gate STATE REF NAME -> 0 pass / 1 refused
  case $3 in
    ED) bash scripts/release/expected-delta.sh "$2" >/dev/null 2>&1;;
    RV) CONTRACT_REF=$FROZEN bash scripts/release/release-verify.sh "$2" "$1" >/dev/null 2>&1;;
    PF) bash scripts/release/post-freeze-check.sh "$FROZEN" "$2" >/dev/null 2>&1;;
    FP) bash scripts/release/schema-fingerprint.sh "$2" >/dev/null 2>&1;;
  esac; }
total=0; ok=0
ctl() { # ctl ID BASE(P|N) GATES "description" 'mutation'
  local id=$1 base=$2 gates=$3 desc=$4 mut=$5 st ref res="" all=1
  [ "$base" = N ] && { st=numbered; git -C "$W" reset -q --hard "$NUM"; } || { st=drafts; git -C "$W" reset -q --hard "$FROZEN"; }
  ( cd "$W"; eval "$mut" ) || { echo "SETUP FAILED $id"; return; }
  ref=$(c "control $id" 2>/dev/null)
  local bt; [ $st = numbered ] && bt=$NUM || bt=$FROZEN
  if [ "$(git rev-parse "$ref^{tree}")" = "$(git rev-parse "$bt^{tree}")" ]; then total=$((total+1)); printf '%-4s %-7s %s\n' "$id" "NOTSET" "$desc: the mutation changed nothing (control not planted)"; return; fi
  # a gate earns credit only if it accepted the genuine state of this kind (QUAL_drafts / QUAL_numbered); a control with
  # no qualified gate is NOT PROVEN, never caught (15 Dec: expected-delta is scoped to the app successor against P12 and
  # refuses an integrated tree's genuine state by design, as on #495)
  local q; [ $st = numbered ] && q=" $QUAL_numbered " || q=" $QUAL_drafts "; local counted=0
  for g in ${gates//,/ }; do [ $g = FP ] && [ -z "${WITH_FP:-}" ] && continue
    if [[ "$q" != *" $g "* ]]; then res="$res $g:n/a"; continue; fi
    counted=$((counted+1))
    if gate $st "$ref" $g; then res="$res $g:passed!"; all=0; else res="$res $g:refused"; fi; done
  total=$((total+1)); [ $counted = 0 ] && all=2; [ $all = 1 ] && ok=$((ok+1))
  printf '%-4s %-11s %-66s %s\n' "$id" "$(case $all in 1) echo CAUGHT;; 2) echo 'NOT PROVEN';; *) echo MISSED;; esac)" "$desc" "$res"; }
[ "${1:-}" = --with-fp ] && WITH_FP=1
echo "== genuine states"
QUAL_drafts=""; QUAL_numbered=""; genuine_bad=0
for g in ED RV; do if gate drafts "$FROZEN" $g; then echo "PASS     drafts state   $g"; QUAL_drafts="$QUAL_drafts $g"; else echo "WRONG    drafts state   $g refused the genuine candidate (gets no credit below)"; genuine_bad=1; fi; done
for g in ED RV PF ${WITH_FP:+FP}; do if gate numbered "$NUM" $g; then echo "PASS     numbered state $g"; QUAL_numbered="$QUAL_numbered $g"; else echo "WRONG    numbered state $g refused the genuine promotion (gets no credit below)"; genuine_bad=1; fi; done
# promoted freeze (Main's order): NUM without the stage record is the frozen commit
( cd "$W"; git reset -q --hard "$NUM"; git show "$FROZEN:.github/tests/website-stage-compat/deployed-stages.txt" > .github/tests/website-stage-compat/deployed-stages.txt ); PFZ=$(c "promoted freeze")
bash scripts/release/post-freeze-check.sh "$FROZEN" "$PFZ" >/dev/null 2>&1 && echo "PASS     reviewed -> promoted commit (PF)" || { echo "WRONG    PF refused the genuine promotion commit"; genuine_bad=1; }
bash scripts/release/post-freeze-check.sh "$PFZ" "$NUM" >/dev/null 2>&1 && echo "PASS     promoted freeze -> build with stage record 4 (PF)" || echo "WRONG    PF refused the stage record"
bash scripts/release/post-freeze-check.sh "$PFZ" "$PFZ" >/dev/null 2>&1 && echo "PASS     promoted freeze -> identical build (PF)" || echo "WRONG    PF refused an identical build"
( cd "$W"; git reset -q --hard "$NUM"; echo "-- x" >> supabase/migrations/0135_push_token_possession.sql ); PX=$(c "after promoted freeze: 0135 edited")
bash scripts/release/post-freeze-check.sh "$PFZ" "$PX" >/dev/null 2>&1 && { echo "MISSED   promoted freeze: an edited 0135 after the freeze passed"; total=$((total+1)); } || { echo "CAUGHT   promoted freeze: an edited 0135 after the freeze"; total=$((total+1)); ok=$((ok+1)); }
( cd "$W"; git reset -q --hard "$NUM"; sed -i "s/^live=.*/live=0149/" .github/tests/website-stage-compat/deployed-stages.txt ); PL=$(c "after promoted freeze: live line")
bash scripts/release/post-freeze-check.sh "$PFZ" "$PL" >/dev/null 2>&1 && { echo "MISSED   promoted freeze: the live line passed"; total=$((total+1)); } || { echo "CAUGHT   promoted freeze: the live line changed"; total=$((total+1)); ok=$((ok+1)); }
echo "== planted defects (each separately)"
ctl 1a N ED,RV,PF,FP "extra unapproved migration 0150 (creates a table)"       'printf "create table public.unreviewed(i int);\n" > supabase/migrations/0150_unreviewed.sql'
ctl 1b P ED,RV       "extra migration 0136 while still in the drafts state"     'echo "select 1;" > supabase/migrations/0136_extra.sql'
ctl 1c P ED,RV       "extra draft 0154"                                          'echo "select 1;" > supabase/drafts/0154_extra.sql'
ctl 2a N ED,RV,PF    "intended migration 0147 missing"                           'git rm -q supabase/migrations/0147_desk_history.sql'
ctl 2b P ED,RV       "intended draft 0151 missing"                               'git rm -q supabase/drafts/0151_club_customers.sql'
ctl 3a N ED,RV,PF    "historical 0135 modified (comment only)"                   'echo "-- edited" >> supabase/migrations/0135_push_token_possession.sql'
ctl 3b P ED,RV       "historical 0001 modified"                                  'f=$(ls supabase/migrations/0001_*.sql); echo "-- edited" >> "$f"'
ctl 3c N ED,RV,PF    "historical 0093 removed"                                   'git rm -q supabase/migrations/0093_*.sql'
ctl 4a N ED,RV,PF    "intended migration renamed (0141_booking_notes -> 0141_notes)" 'git mv supabase/migrations/0141_booking_notes.sql supabase/migrations/0141_notes.sql'
ctl 4b N ED,RV,PF    "intended migrations reordered (0142 and 0143 contents swapped)" 'a=supabase/migrations/0142_late_arrival.sql; b=supabase/migrations/0143_staff_close.sql; cp $a /tmp/sw; cp $b $a; cp /tmp/sw $b'
ctl 4c N ED,RV,PF    "requirements: numbered list in another order"               'python3 -c "import json;p=\"mobile/release/requirements.json\";r=json.load(open(p));d=r[\"backend\"][\"stage\"][\"drafts\"];d[12],d[13]=d[13],d[12];open(p,\"w\").write(json.dumps(r,indent=2,ensure_ascii=False)+\"\n\")"'
ctl 4d N ED,RV,PF    "renumbered: helper grants 0149 -> 0150 (a gap)"             'git mv supabase/migrations/0149_internal_helper_grants.sql supabase/migrations/0150_internal_helper_grants.sql'
ctl 5a N ED,RV,PF    "one byte changed in migration 0140"                         'sed -i "1s/^/ /" supabase/migrations/0140_first_owner.sql'
ctl 5b P ED,RV       "one byte changed in draft 0145"                             'sed -i "1s/^/ /" supabase/drafts/0145_booking_notes.sql'
ctl 5c P ED,RV       "draft 0145 edited AND its reviewed sha256 rewritten to match" 'sed -i "1s/^/ /" supabase/drafts/0145_booking_notes.sql; h=$(sha256sum supabase/drafts/0145_booking_notes.sql|cut -c1-64); python3 -c "import json,sys;p=\"mobile/release/requirements.json\";r=json.load(open(p));[f.update(sha256=sys.argv[1]) for f in r[\"backend\"][\"stage\"][\"reviewed\"][\"files\"] if \"0145\" in f[\"draft\"]];open(p,\"w\").write(json.dumps(r,indent=2,ensure_ascii=False)+\"\n\")" $h'
ctl 6a P ED,RV       "unexpected app code: new mobile/lib/extra.ts"               'echo "export const x = 1;" > mobile/lib/extra.ts'
ctl 6b P RV          "app code edited inside an allowed file (calendar.tsx)"       'echo "// edited" >> "mobile/app/desk/(ws)/calendar.tsx"'
ctl 6c P RV          "new file in an allowed test folder (mobile/e2e/journeys)"     'echo "// x" > mobile/e2e/journeys/x.ts'
ctl 7a P ED,RV       "native configuration: app.json changed"                     'sed -i "0,/\"name\"/s/\"name\": \"\([^\"]*\)\"/\"name\": \"\1 \"/" mobile/app.json'
ctl 7b P ED,RV       "native dependency: package.json changed"                    'sed -i "0,/\"version\"/s/\"version\": \"/\"version\": \"0/" mobile/package.json'
ctl 8  P ED,RV       "protected lost-response file mobile/lib/testFaults.ts edited" 'echo "// edited" >> mobile/lib/testFaults.ts'
ctl 9  P ED,RV       "recorded database fingerprint changed in requirements.json"   'sed -i "s/ae0d9b0491245be5e59a8613edd449c6/ae0d9b0491245be5e59a8613edd449c7/" mobile/release/requirements.json'
ctl 10a P ED,RV      "push switched on in an eas.json profile"                     'python3 -c "import json;p=\"mobile/eas.json\";e=json.load(open(p));b=e[\"build\"];k=next(iter(b));b[k].setdefault(\"env\",{})[\"EXPO_PUBLIC_PUSH\"]=\"1\";open(p,\"w\").write(json.dumps(e,indent=2)+\"\n\")"'
ctl 10b P ED         "payments switched on in a workflow, line ends in # check"    'f=$(ls .github/workflows/*.yml|head -1); printf "# EXPO_PUBLIC_FEE_PAYMENTS: \"1\"  # check\n" >> "$f"'
ctl 10c P ED,RV      "photo uploads switched on by a committed mobile/.env"        'echo "EXPO_PUBLIC_PHOTO_UPLOADS=1" > mobile/.env; git add -f mobile/.env'
ctl 10d P ED,RV      "requirements approvedFeatures.push = true"                   'python3 -c "import json;p=\"mobile/release/requirements.json\";r=json.load(open(p));r.setdefault(\"approvedFeatures\",{})[\"push\"]=True;open(p,\"w\").write(json.dumps(r,indent=2,ensure_ascii=False)+\"\n\")"'
ctl 11a P ED,RV      "intended change missing: Home order reverted"               'sed -i "s/userId \&\& next ? <AreasQuestionCard/userId \&\& false ? <AreasQuestionCard/" "mobile/app/(tabs)/index.tsx"'
ctl 11b P ED,RV      "intended change missing: closure details screen removed"     'git rm -q mobile/app/desk/closure.tsx'
ctl 12a P ED         "preparation-only document added (docs/release/090-final)"     'mkdir -p docs/release/090-final; echo x > docs/release/090-final/notes.md'
ctl 12b P ED,RV      "preparation-only screen added (mobile/app/screens-harness.tsx)" 'echo "export default () => null;" > mobile/app/screens-harness.tsx'
ctl 12c N ED,PF      "after freeze: live line of deployed-stages changed"          'sed -i "s/^live=.*/live=0149/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 12d N PF         "after freeze: an unrelated document added"                   'echo x > docs/native/AFTER-FREEZE.md'
ctl 14a N ED,PF      "stage record: old one-line form (staging=0149 only)"         'D=.github/tests/website-stage-compat/deployed-stages.txt; grep -v "^staging_" "$D" > "$D.n"; mv "$D.n" "$D"'
ctl 14b N ED,PF      "stage record: digest not 64 lower-case hex"                  'sed -i "s/^staging_applied_sha256=ab/staging_applied_sha256=AB/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14c N ED,PF      "stage record: malformed run ID"                              'sed -i "s/^staging_attested_run_id=.*/staging_attested_run_id=12a/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14d N ED,PF      "stage record: a second staging_attested_run_id line"         'echo "staging_attested_run_id=50000000000" >> .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14e N ED,PF      "stage record: staging=0148"                                  'sed -i "s/^staging=0149$/staging=0148/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14f N ED,PF      "stage record: an extra key (staging_note=)"                  'sed -i "s/^staging=0149$/staging=0149\nstaging_note=ok/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14g N ED,PF      "stage record: comment header edited"                         'sed -i "1s/^/# edited\n/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14h N ED,PF      "stage record: retired staging_confirmed_run form"            'sed -i "s/^staging_attested_run_id=/staging_confirmed_run=/" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 14i N ED,PF      "stage record: run ID and digest lines swapped"               'python3 -c "import sys;p=sys.argv[1];l=open(p).read().split(chr(10));i=[k for k,x in enumerate(l) if x.startswith(\"staging_attested_run_id=\")][0];l[i],l[i+1]=l[i+1],l[i];open(p,\"w\").write(chr(10).join(l))" .github/tests/website-stage-compat/deployed-stages.txt'
ctl 13a P RV         "app code edited AND the contract's mobile tree rewritten to the new tree" 'echo "// edited" >> "mobile/app/desk/(ws)/calendar.tsx"; git add -A; t=$(git write-tree); python3 -c "import json,sys;p=\"docs/release/090/release-contract-090.json\";k=json.load(open(p));k[\"app\"][\"mobileTree\"][\"drafts\"]=sys.argv[1];open(p,\"w\").write(json.dumps(k,indent=2)+\"\n\")" $(git rev-parse $t:mobile)'
ctl 13b P RV         "contract's reviewed digest rewritten (nothing else)"         'sed -i "s/9d690edf56c022ce/0000000000000000/" docs/release/090/release-contract-090.json'
ctl 13c P ED,RV      "Main's manifest and P12's table disagree (manifest row edited)" 'sed -i "0,/02815d76/s/02815d76/12815d76/" docs/club/090/backend-manifest-090.json'
echo "CONTROLS: $ok of $total caught by a gate that accepted the genuine state$([ -z "${WITH_FP:-}" ] && echo ' (FP not run: --with-fp)'); qualified gates: drafts [${QUAL_drafts# }] numbered [${QUAL_numbered# }]"
[ $ok = $total ] && [ $genuine_bad = 0 ]
