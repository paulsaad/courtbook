#!/usr/bin/env bash
# The 0.9.0 promotion (register A5), as one deterministic step, for a REVIEWED PR only. Prepared 13 Dec; nothing is
# promoted by preparing it. Run it in a scratch worktree (the rehearsals do) or, once Paul authorizes A5, on the
# promotion branch:
#   bash supabase/tools/promotion/promote_090.sh promote   move the 14 drafts to supabase/migrations/0136…0149 exactly as
#                                                           docs/club/090/backend-manifest-090.json says (moved, never
#                                                           edited), and update the release-set guard (below)
#   bash supabase/tools/promotion/promote_090.sh verify    on a promoted tree: every manifest file is in place with its
#                                                           sha256, no draft left, numbers contiguous from 0136 after base
#                                                           0135, no number used twice, the legacy restrict still staged,
#                                                           the workflow knows each step and every check file exists
# Refuses (exit 1) on any difference; prints one line per check.
set -u
cd "$(dirname "$0")/../../.."
M=docs/club/090/backend-manifest-090.json
fail=0; say() { printf '%-4s %s\n' "$1" "$2"; [ "$1" = ok ] || fail=1; }
rows() { python3 -c "import json; m=json.load(open('$M')); [print(f['draft'], f['migration'], f['sha256']) for f in m['files']]"; }
base=$(python3 -c "import json; print(json.load(open('$M'))['base'])")

case "${1:-}" in
  promote)
    [ -z "$(git status --porcelain)" ] || { echo "refusing: the worktree has uncommitted changes"; exit 1; }
    ls supabase/migrations | grep -qE '^01(3[6-9]|4[0-9])_' && { echo "refusing: a 0136–0149 file is already in supabase/migrations"; exit 1; }
    last=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*\.sql$/\1/p' | sort | tail -1)
    [ "$last" = "$base" ] || { echo "refusing: the last migration is $last, the manifest's base is $base"; exit 1; }
    while read -r d m s; do
      [ -f "$d" ] || { echo "refusing: $d missing"; exit 1; }
      [ "$(sha256sum "$d" | cut -d' ' -f1)" = "$s" ] || { echo "refusing: $d differs from the manifest"; exit 1; }
    done < <(rows)
    while read -r d m s; do git mv "$d" "$m"; done < <(rows)
    # release-set guard: the folder is now 0001–0093, 0099–0112, 0114–0119, 0121–0130, 0132–0149; the legacy restrict
    # stays staged (its own number comes in its own PR: PROMOTION-SEQUENCE-090.md, N1).
    python3 - <<'PY'
p = 'supabase/tests/candidate/release_set.sh'; s = open(p).read()
s = s.replace("echo 0132; echo 0133; echo 0134; echo 0135) )", "seq -f '%04g' 132 149) )")
s = s.replace('0121–0130, 0132–0135 ($(echo', '0121–0130, 0132–0149 ($(echo')
s = s.replace("ls supabase/migrations | grep -qE '^01(20|31|36)_' && say FAIL \"a retired (0120, 0131) or staged (0136) number is in the folder\" || say ok \"no 0120, 0131 or 0136 file in the folder\"",
              "ls supabase/migrations | grep -qE '^01(20|31)_|legacy_booking_restrict' && say FAIL \"a retired number (0120, 0131) or the staged legacy restrict is in the folder\" || say ok \"no 0120 or 0131 file; the legacy restrict is not in the folder\"")
s = s.replace('[ $fail = 0 ] && echo "RELEASE SET: PASS"', '''missing=""; for n in $(seq 136 149); do for k in preflight postcheck; do [ -f supabase/live/c090_0${n}_$k.sql ] || missing="$missing c090_0${n}_$k"; done; done
[ -z "$missing" ] && say ok "read-only preflight and postcheck for every 0.9.0 step 0136–0149 (28 files)" || say FAIL "0.9.0 check files missing:$missing"
bash supabase/tools/promotion/promote_090.sh verify >/dev/null && say ok "0.9.0 promotion: every file byte for byte the manifest's" || say FAIL "0.9.0 promotion verify failed (promote_090.sh verify)"
[ $fail = 0 ] && echo "RELEASE SET: PASS"''')
open(p, 'w').write(s)
PY
    git add -A supabase/migrations supabase/drafts supabase/tests/candidate/release_set.sh
    echo "promoted: $(rows | wc -l) files (0136–0149); release-set guard updated; nothing committed"
    ;;
  verify)
    while read -r d m s; do
      if [ -f "$m" ] && [ "$(sha256sum "$m" | cut -d' ' -f1)" = "$s" ]; then :; else say FAIL "$m missing or differs from the manifest"; fi
      [ -f "$d" ] && say FAIL "$d still present (moved, never copied)"
    done < <(rows)
    [ $fail = 0 ] && say ok "the 14 files are in supabase/migrations byte for byte; no draft left behind"
    nums=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*\.sql$/\1/p' | sort)
    # 15 Dec (WS35/WS19): the applied migrations 0001–0135 are exactly the reviewed ones (git blob ids, int e7209cba):
    # an edit to an applied file would never reach staging or live but would change every fresh build.
    applied=$(git ls-tree HEAD supabase/migrations/ | awk '{split($4,a,"/"); if (substr(a[3],1,4) <= "0135") print $3, a[3]}' | sha256sum | cut -c1-16)
    [ "$applied" = 9d690edf56c022ce ] && say ok "0001–0135 are the applied files, unchanged (9d690edf56c022ce)" || say FAIL "0001–0135 differ from the applied files ($applied, wanted 9d690edf56c022ce)"
    [ -z "$(echo "$nums" | uniq -d)" ] && say ok "no number used twice" || say FAIL "a number is used twice: $(echo "$nums" | uniq -d | paste -sd' ')"
    got=$(echo "$nums" | awk '$0 > "0135"' | paste -sd' '); want=$(seq -f '%04g' 136 149 | paste -sd' ')
    [ "$got" = "$want" ] && say ok "after $base: exactly 0136–0149, contiguous" || say FAIL "after $base: [$got], wanted [$want]"
    [ "$(rows | tail -1 | awk '{print $2}')" = supabase/migrations/0149_internal_helper_grants.sql ] && say ok "the internal helper grants are last (0149)" || say FAIL "0149 is not the internal helper grants"
    [ -f supabase/staged/0136_legacy_booking_restrict.sql ] && ! ls supabase/migrations | grep -q legacy_booking_restrict && say ok "the legacy restrict stays staged (not in the folder)" || say FAIL "the legacy restrict is not where it should be"
    grep -lE '^\s*(begin|commit)\s*;' $(rows | awk '{print $2}') >/dev/null 2>&1 && say FAIL "a 0.9.0 file has its own BEGIN or COMMIT" || say ok "no 0.9.0 file has its own BEGIN or COMMIT"
    W=.github/workflows/staging-db.yml
    for n in $(seq 136 149); do grep -q "0${n}) need='^0$((n - 1))_'" $W || { say FAIL "staging-db.yml has no reviewed step for 0$n"; break; }; done
    grep -q "0${n}) need=" $W && say ok "staging-db.yml: each of 0136–0149 has its own step, in order"
    python3 supabase/tools/promotion/gen_c090_checks.py --check >/dev/null && say ok "the 28 read-only checks are generated from this manifest" || say FAIL "supabase/live/c090_* differ from the generator"
    [ $fail = 0 ] && echo "PROMOTION 090: VERIFIED" || echo "PROMOTION 090: FAIL"
    exit $fail
    ;;
  *) echo "usage: promote_090.sh promote|verify"; exit 2 ;;
esac
