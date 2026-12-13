#!/usr/bin/env bash
# WS15 (11 Dec): every function a 0.9.0 draft (re)defines is either new, or an INTENDED replacement listed below with its
# reason. A duplicate across drafts or a replacement of a 0.8.0 migration function that is not listed fails: a later draft
# must never silently put back an older rule. For each listed draft-over-draft replacement, the built database (club090,
# drafts applied in build.sh's order) must hold the LATER version (a marker only that version contains).
# 0140's rank rewrite redefines 36 functions dynamically; those are checked by gate_audit.sh, not here.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/draft_definitions.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}
python3 - "$SRC" <<'PYEND'
import re, glob, os, subprocess, sys
src = sys.argv[1]
# function → (draft that replaces, what it replaces, reason, marker of the intended final version or None)
INTENDED = {
  "assert_club_editor":      ("0153", "0140", "the editor gate: manager or owner, or onboarding assistance for photos (11 Dec)", "require_club_setup"),
  "assert_club_editor_as":   ("0153", "0140", "the same gate for an explicit actor, photos only during set-up (11 Dec)", "club_setup_admin_as"),
  "clubs_admin_guard":       ("0153", "0140", "an admin fills in a club's own details only during set-up (11 Dec)", "club_setup_admin"),
  "assert_valid_block":      ("0143", "0076", "blocks follow the weekly hours and their intervals", None),
  "assert_valid_court_slot": ("0143", "0084", "slots follow the weekly hours, several intervals a day", None),
  "bookings_validate_slot":  ("0143", "0012", "the slot trigger checks the weekly hours", None),
  "mark_no_show":            ("0143", "0014", "an arrived booking cannot be a no-show; undo window", None),
  "club_open_hours":         ("0143", "0142", "reports' open hours follow the weekly schedule", "club_intervals_on"),
  "admin_set_club_owner":    ("0150", "0140", "first owner only; a second owner is a transfer", "owner_exists"),
  "clubs_publish_guard":     ("0153", "0081", "publishing needs MatchSlot approval (WS5)", "club_not_approved"),
  "club_customers":          ("0151", "0142", "phone search understands Lebanese numbers; paging with a total", "phone_digits"),
  "club_find_bookings":      ("0151", "0142", "Find uses the same phone understanding", "phone_matches"),
  "club_rank_at_least":      ("0153", "0140", "the platform read gate leaves a retired device-test fixture out (WS6, 12 Dec)", "fixture_retired_at"),
  "club_id_readable_by_me":  ("0153", "0078", "courts and prices of a retired device-test fixture are read by nobody (WS6, 12 Dec)", "fixture_retired_at"),
  "is_staff_of":             ("0140", "0001", "F-R1/R-2: an account under closure or suspended is no club staff (13 Dec)", "club_powers_barred"),
  "club_booking_contacts":   ("0151", "0048", "F-A1: an admin's read is recorded and phones masked unless a member (13 Dec)", "admin_customer_read"),
  "club_recent_guests":      ("0151", "0047", "F-A1: an admin's read is recorded and phones masked unless a member (13 Dec)", "admin_customer_read"),
  "desk_bookings":           ("0151", "0125", "F-A1 (review of #458): an admin's calendar read masks walk-in phones unless a member", "admin_customer_read"),
  "desk_booking":            ("0151", "0125", "F-A1 (review of #458): the same for one booking", "admin_customer_read"),
  "club_visible_to_me":      ("0153", "0085", "Paul 13 Dec: a retired test club is in no list or selection, for any caller (admin included)", "fixture_retired_at"),
  "my_clubs":                ("0153", "0142", "Paul 13 Dec: no retired test club in the staff picker (the barred-account line kept)", "fixture_retired_at"),
  "coach_listed_at":         ("0153", "0022", "coach audit C-1/C-2: listed = not blocked, account not barred, club readable by the viewer", "coach_profile_listable"),
  "coaches_at_club":         ("0153", "0078", "coach audit C-1/C-2: the same rule (coach_listed_at)", "coach_listed_at"),
  "coach_card":              ("0153", "0078", "coach audit C-1/C-2: the same rule (coach_visible_to_me)", "coach_visible_to_me"),
  "coaches_directory":       ("0153", "0078", "coach audit C-1: blocked or barred coaches left out", "coach_profile_listable"),
}
def defs(files):
    d = {}
    for f in files:
        s = open(f).read()
        for m in re.finditer(r'create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_0-9]+)\s*\(', s, re.I):
            d.setdefault(m.group(1).lower(), []).append(os.path.basename(f)[:4])
    return d
mig = defs(sorted(glob.glob('supabase/migrations/*.sql')))
drafts = sorted(glob.glob('supabase/drafts/0*.sql'))
dr = defs(drafts)
n = f = 0
def chk(name, ok, detail=""):
    global n, f
    n += 1
    if not ok: f += 1
    print(("ok   " if ok else "FAIL ") + name + ("" if ok or not detail else f" — {detail}"))
present = {os.path.basename(x)[:4] for x in drafts}
dups = {k: v for k, v in dr.items() if len(v) > 1}
unlisted_dups = {k: v for k, v in dups.items() if k not in INTENDED}
chk("D1 no function is defined by two drafts unless the replacement is listed", not unlisted_dups, str(unlisted_dups))
over = {k: (mig[k][-1], v) for k, v in dr.items() if k in mig}
unlisted_over = {k: v for k, v in over.items() if k not in INTENDED}
chk("D2 no draft replaces a 0.8.0 migration function unless the replacement is listed", not unlisted_over, str(unlisted_over))
for k, (who, what, why, marker) in INTENDED.items():
    if who not in present: continue
    chk(f"D3 {k}: replaced by {who} only ({why})", dr.get(k, [])[-1:] == [who], str(dr.get(k)))
    if marker:
        body = subprocess.run(["sudo", "-u", "postgres", "psql", "-X", "-At", "-d", src, "-c",
                               f"select string_agg(prosrc, ' ') from pg_proc where proname = '{k}' and pronamespace = 'public'::regnamespace"],
                              capture_output=True, text=True).stdout
        chk(f"D4 {k}: the database holds {who}'s version (contains {marker})", marker in body)
chk("D5 booking_money_figures is defined once, in the money draft 0141", dr.get("booking_money_figures") == ["0141"], str(dr.get("booking_money_figures")))
print(f"\n{n} checks, {f} failed")
print("DRAFT DEFINITIONS: PASS" if f == 0 else "DRAFT DEFINITIONS: FAIL")
sys.exit(1 if f else 0)
PYEND
