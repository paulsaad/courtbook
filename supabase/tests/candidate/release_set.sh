#!/usr/bin/env bash
# Release-set guard for the 4 Dec staging release (LOCAL; reads the checkout only; changes nothing).
# Replaces the 0.5.0 guard (0001–0103 only), which by design failed on every M12 candidate (Aux, 4 Dec).
# The branch must carry exactly 0001–0093, 0099–0112 and 0114 as migrations:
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
expected=$( (seq -f '%04g' 1 93; seq -f '%04g' 99 112; echo 0114) )
[ "$nums" = "$expected" ] && say ok "migrations are exactly 0001–0093, 0099–0112 and 0114 ($(echo "$nums" | wc -l | tr -d ' ') files)" \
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
[ $fail = 0 ] && echo "RELEASE SET: PASS" || echo "RELEASE SET: FAIL"
exit $fail
