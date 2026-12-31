#!/usr/bin/env bash
# Release-set guard (LOCAL; reads the checkout only; changes nothing). 8 Dec: moved from the 4 Dec staging set
# (0001–0093, 0099–0112, 0114: it failed on every later candidate by design) to the 0.8.0 set, keeping every 4 Dec check
# that still applies. The branch must carry exactly 0001–0093, 0099–0112, 0114–0119, 0121–0130, 0132–0135 (9 Dec):
#   - 0120 and 0131 are retired numbers; 0136 is staged (supabase/staged; renumbered from 0134 on 9 Dec), never in the folder;
#   - the retired payment numbers 0094–0098 are absent (the workflows also refuse them by file, name and record);
#   - 0113 does not exist (a number with no reviewed step is refused by the staging allowlist);
#   - every migration from 0099 has its reviewed undo or recovery file, or is documented as forward only (0109);
#   - every staging/live step has its read-only preflight and postcheck;
#   - the earlier review corrections are still present.
#   bash supabase/tests/candidate/release_set.sh
set -u
cd "$(dirname "$0")/../../.."
fail=0
say() { printf '%-4s %s\n' "$1" "$2"; [ "$1" = ok ] || fail=1; }
nums=$(ls supabase/migrations/*.sql | xargs -n1 basename | cut -c1-4)
expected=$( (seq -f '%04g' 1 93; seq -f '%04g' 99 112; seq -f '%04g' 114 119; seq -f '%04g' 121 130; seq -f '%04g' 132 149) )
[ "$nums" = "$expected" ] && say ok "migrations are exactly 0001–0093, 0099–0112, 0114–0119, 0121–0130, 0132–0149 ($(echo "$nums" | wc -l | tr -d ' ') files)" \
  || say FAIL "migration set differs: $(diff <(echo "$expected") <(echo "$nums") | grep '^[<>]' | tr '\n' ' ')"
[ "$(ls supabase/migrations | cut -c1-4 | sort | uniq -d)" = "" ] && say ok "no migration number is used twice" || say FAIL "a migration number is used twice"
ls supabase/migrations | grep -qE '^009[4-8]' && say FAIL "a retired payment migration (0094–0098) is on this branch" || say ok "no 0094–0098 file"
ls supabase/migrations | grep -q '^0113' && say FAIL "a 0113 file exists (no reviewed step)" || say ok "no 0113 file"
missing=""
for n in 0099 0100 0101 0103 0104 0105 0106 0107 0108 0110 0111 0112 0114; do [ -f supabase/rollback/${n}_down.sql ] || missing="$missing ${n}_down"; done
[ -f supabase/rollback/0102_recovery.sql ] && [ ! -f supabase/rollback/0102_down.sql ] || missing="$missing 0102_recovery(or a 0102_down present)"
[ ! -f supabase/rollback/0109_down.sql ] || missing="$missing (0109_down present: 0109 is forward only)"
for f in 0111_pause_photo_uploads 0111_resume_photo_uploads 0112_pause_capture 0112_resume_capture; do [ -f supabase/recovery/$f.sql ] || missing="$missing $f"; done
[ -z "$missing" ] && say ok "undo and recovery files: 0099–0101, 0103–0108, 0110–0112, 0114 down; 0102 recovery only; 0109 forward only; 0111/0112 pause and resume" \
  || say FAIL "undo/recovery files wrong:$missing"
checks="staff_moves_preflight staff_moves_postcheck sports_0100_preflight sports_0100_postcheck photos_0101_preflight photos_0101_postcheck
chat_0102_preflight chat_0102_postcheck privileges_0103_preflight privileges_0103_postcheck rebrand_0104_preflight rebrand_0104_postcheck
m12_1_0105_preflight m12_1_0105_postcheck m12_2_0106_preflight m12_2_0106_postcheck m12_3_0107_preflight m12_3_0107_postcheck
m12_4_0108_preflight m12_4_0108_postcheck m12_5_0109_preflight m12_5_0109_postcheck m12_6_0110_preflight m12_6_0110_postcheck
preapproval_0111_preflight preapproval_0111_postcheck apple_0112_preflight apple_0112_postcheck m12_7_0114_preflight m12_7_0114_postcheck"
missing=""; for c in $checks; do [ -f supabase/live/$c.sql ] || missing="$missing $c"; done
[ -z "$missing" ] && say ok "read-only preflight and postcheck for every step 0099–0112 and 0114 (30 files)" || say FAIL "check files missing:$missing"
grep -q "0114) needs='^0110_'" .github/workflows/staging-db.yml && grep -qE "0099\|0100\|0101\|0102\|0103\|0104\|0105\|0106\|0107\|0108\|0109\|0110\|0111\|0112\|0114[|)]" .github/workflows/staging-db.yml \
  && say ok "staging workflow: every number from 0099 has a reviewed step; 0114 after 0110" || say FAIL "staging workflow allowlist or M12 order changed"
grep -q "interval '30 days'" supabase/migrations/0101_player_photos.sql && grep -q "photo_hold_release_guard" supabase/migrations/0101_player_photos.sql \
  && grep -q "'table_tennis', 'Table tennis', null, 80, false" supabase/migrations/0100_sports_catalogue.sql \
  && say ok "review corrections present: I-1 (table tennis inactive), I-2 (30 days), I-3 (release guard)" || say FAIL "a #108 review correction is missing"
grep -q "photo_uploads_paused" supabase/migrations/0111_photo_preapproval.sql && say ok "0111 carries the upload hold (it lands held)" || say FAIL "0111 has no upload hold"
# ---- 0.8.0 (8 Dec): the later steps
ls supabase/migrations | grep -qE '^01(20|31)_|legacy_booking_restrict' && say FAIL "a retired number (0120, 0131) or the staged legacy restrict is in the folder" || say ok "no 0120 or 0131 file; the legacy restrict is not in the folder"
[ -f supabase/staged/0136_legacy_booking_restrict.sql ] && [ -f supabase/staged/0136_down.sql ] && say ok "0136 restrict is staged with its undo" || say FAIL "0136 is not staged as expected"
missing=""
for n in 0115 0116 0118 0119 0121 0122 0123 0124 0125 0127 0128 0129 0130 0132 0133 0134 0135; do [ -f supabase/rollback/${n}_down.sql ] || missing="$missing ${n}_down"; done
[ -f supabase/rollback/0126_forward_fix.md ] && [ ! -f supabase/rollback/0126_down.sql ] || missing="$missing 0126_forward_fix(or a 0126_down present)"
[ ! -f supabase/rollback/0117_down.sql ] || missing="$missing (0117_down present: 0117 is forward only, uploads stay paused)"
[ -z "$missing" ] && say ok "undo files: 0115–0116, 0118–0119, 0121–0125, 0127–0130, 0132–0135; 0126 forward fix only; 0117 forward only" || say FAIL "undo files wrong:$missing"
missing=""
for c in notices_0115 reports_0116 photos_0117 payments_0118 notices_0119 conversations_0121 realtime_0122 confirmations_0123 push_0124 m1_0125 m1_0126 \
         b080_0127 b080_0128 b080_0129 b080_0130 b080_0132 b080_0133 b080_switch; do
  for k in preflight postcheck; do [ -f supabase/live/${c}_$k.sql ] || missing="$missing ${c}_$k"; done
done
[ -z "$missing" ] && say ok "read-only preflight and postcheck for every step 0115–0133 and the legacy switch" || say FAIL "check files missing:$missing"
for m in 0127 0128 0129 0130 0132 0133; do grep -q "$m) need='^" .github/workflows/staging-db.yml || { say FAIL "staging-db.yml has no reviewed step for $m"; break; }; done
grep -q "0127) need='^0126_'" .github/workflows/staging-db.yml && say ok "staging workflow: 0127–0133 each have their own step, 0127 after 0126" || say FAIL "staging workflow 0.8.0 B steps missing"
missing=""; for n in $(seq 136 149); do for k in preflight postcheck; do [ -f supabase/live/c090_0${n}_$k.sql ] || missing="$missing c090_0${n}_$k"; done; done
[ -z "$missing" ] && say ok "read-only preflight and postcheck for every 0.9.0 step 0136–0149 (28 files)" || say FAIL "0.9.0 check files missing:$missing"
bash supabase/tools/promotion/promote_090.sh verify >/dev/null && say ok "0.9.0 promotion: every file byte for byte the manifest's" || say FAIL "0.9.0 promotion verify failed (promote_090.sh verify)"
[ $fail = 0 ] && echo "RELEASE SET: PASS" || echo "RELEASE SET: FAIL"
exit $fail
