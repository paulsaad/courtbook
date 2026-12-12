#!/usr/bin/env python3
"""WS7 (10 Dec night): docs/club/090/08-NATIVE-CONTRACT.md, generated from the database itself so it cannot drift.

  python3 supabase/tests/club090/native_contract.py gen     write the document from club090 (build.sh)
  python3 supabase/tests/club090/native_contract.py check   regenerate and compare with the committed document (exit 1
                                                           on any difference: a function, an argument, a return
                                                           column or an error code changed without the contract)

Per operation the database gives: the exact arguments (names, types, defaults), the exact answer (scalar, jsonb or
columns), the volatility, who may execute it (grants), the minimum club rank (from require_club_rank / club_can /
club_rank_at_least / is_staff_of in its body) and every literal error code it raises, including those of the guards it
calls. The hand-written part (NOTES below) says what the database cannot: idempotency, paging, clock and money rules.
LOCAL ONLY: reads club090 (psql as postgres), writes nothing to any database.
"""
import json, os, re, subprocess, sys

DB = os.environ.get("CONTRACT_DB", "club090")
DOC = os.path.join(os.path.dirname(__file__), "../../../docs/club/090/08-NATIVE-CONTRACT.md")
VERSION = "1.1.0"   # 12 Dec: Paul's decisions D1, E3, P4 (operations added; nothing removed or renamed)

# the operations the club workspace uses: Aux's native calls (club/090-native 1ace3640, mobile/) and the website's
# /staff pages, restricted to club work; plus every 0.9.0 draft operation an authenticated user may execute
OPS = {
    "Identity and access": ["my_clubs", "club_staff_list", "club_invitations_list", "create_club_invitation", "accept_club_invitation",
                            "confirm_club_invitation", "revoke_club_invitation", "club_set_role", "club_remove_member",
                            "request_ownership_transfer", "accept_ownership_transfer", "approve_ownership_transfer",
                            "cancel_ownership_transfer", "club_access_log_list"],
    "Player: reschedule proposals (draft 0149)": ["my_reschedule_proposals", "accept_reschedule", "decline_reschedule"],
    "Overview and reports": ["club_overview", "club_usage_report", "club_period_report", "club_period_totals", "club_customers",
                             "club_customer_bookings",
                             "club_setup_preview"],
    "Calendar reads": ["desk_bookings", "desk_cancelled_bookings", "desk_occupancy", "desk_booking", "desk_marks", "desk_day_version",
                       "desk_payment_states", "club_booking_ledger", "club_booking_attendance", "club_courts_free_now", "club_recent_guests", "club_booking_contacts", "club_find_bookings",
                       "club_day_slots", "club_hours_on", "club_hours_week", "club_date_exceptions", "club_bookings_outside_hours_list"],
    "Booking lifecycle (desk)": ["staff_book_req", "desk_request_outcome", "desk_withdraw_request", "staff_book", "quote_move", "move_booking_priced", "club_cancel_booking", "mark_arrived", "undo_arrived", "mark_no_show", "undo_no_show", "club_cancel_after_arrival", "cancel_after_arrival_reason_codes", "register_late_arrival", "shorten_booking", "propose_reschedule", "withdraw_reschedule", "desk_reschedule_proposals"],
    "Court time": ["staff_block", "staff_block_series", "staff_end_block_series", "club_set_hours"],
    "Booking notes (draft 0145)": ["add_booking_note", "booking_notes_list", "withdraw_booking_note"],
    "Money": ["my_cash_session", "open_cash_session", "close_cash_session", "record_reception_payment", "void_reception_payment",
              "owner_money_entry", "club_money_day", "club_staff_close", "club_staff_close_check",
              "club_open_drawers", "owner_close_cash_session", "drawer_close_reason_codes"],
    "Customer privacy (draft 0151)": ["club_remove_guest_details", "removal_identity_codes", "club_removal_requests"],
}

# what the database cannot say. Keys: idem (idempotency), page (paging/limits), time (clock and dates), money, note.
NOTES = {
    "my_clubs": {"note": "The caller's memberships. A platform admin is not a member: empty."},
    "club_staff_list": {"note": "0.8.0 read of the club's staff."},
    "create_club_invitation": {"idem": "Not idempotent: each call makes a new single-use link (at most 20 open per club). The token is returned once; only its hash is stored.",
                               "time": "Expires 72 h after creation (database clock)."},
    "accept_club_invitation": {"idem": "Repeating by the same account answers the same status; by another account: invitation_invalid."},
    "confirm_club_invitation": {"note": "Membership exists only after the inviter's rank confirms the account that accepted."},
    "club_set_role": {"idem": "Same role again: 'unchanged'.", "note": "Waits for the subject's running writes (their membership row is held FOR SHARE by club_can); every later write sees the new role (perm_races.sh)."},
    "club_remove_member": {"note": "Waits for the subject's running writes; later writes are refused 'forbidden' (perm_races.sh). Leaving oneself: any rank; the last owner is refused at commit."},
    "club_access_log_list": {"page": "Keyset: p_before = the 'at' of the last row shown; p_limit default 50."},
    "club_overview": {"time": "p_day is the club's local date (default: today there).", "money": "Integer cents; 'money' is {state: not_permitted} below manager."},
    "club_usage_report": {"page": "Range at most 93 days (range_too_long).", "time": "Club-local dates, inclusive."},
    "club_period_report": {"time": "Club-local dates, inclusive; one row per day.", "money": "Integer cents."},
    "club_period_totals": {"time": "Club-local dates, inclusive.", "money": "Integer cents."},
    "club_customers": {"page": "p_limit default 50 (max 200), p_offset default 0; total_matches = all matches before paging (draft 0151). Stable order: latest booking first, then customer_key.",
                       "note": "Only people who booked at this club. Phone search (draft 0151): Arabic-Indic digits, +961, 00961, the leading 0 and punctuation are understood; a phone-only text with fewer than 3 digits that matter matches nobody. Walk-ins are grouped by name + phone digits; nothing is merged automatically (D-CU1)."},
    "club_customer_bookings": {"page": "p_limit default 30 (max 100), p_offset; total_matches. Upcoming first (soonest), then past (latest first).",
                               "money": "Integer cents from booking_money (the figures the desk's money day shows).",
                               "note": "p_customer is a customer_key from club_customers. A key with no booking at this club returns nothing; a malformed key: bad_customer."},
    "club_booking_ledger": {"page": "p_limit default 50 (max 200), p_offset; newest first; total_matches.",
                            "money": "Integer cents, signed as stored (a void is negative). ledger_rev = the booking's revision for record_reception_payment's p_seen_ledger_rev; entry_rev = the revision just after that entry.",
                            "note": "Draft 0152. not_found for a booking outside the caller's club (no existence hint). actor_name and reason: managers and owners always; a receptionist only on her own entries (otherwise null = 'another staff member'). can_void is a hint; void_reception_payment decides. reverses_entry / reversed_by_entry link a void and its payment."},
    "club_booking_attendance": {"note": "Draft 0152. Current arrival / no-show (current = true) plus every late-arrival audit row (0146), oldest first. The actor is the server's (arrived_by, no_show_by, by_profile), never caller-supplied; '(closed account)' when the account has no name. late_minutes from the booking's start. not_found outside the caller's club."},
    "desk_day_version": {"note": "Live fingerprint of everything the desk shows for the range: poll it (e.g. every 5–10 s) and re-read only when it changes."},
    "club_find_bookings": {"page": "Offset paging: p_limit default 30, p_offset default 0; total_matches. Phones as in club_customers (draft 0151).", "time": "p_from/p_to are club-local dates (optional)."},
    "club_hours_on": {"page": "At most 62 days per call (range_too_long).", "time": "Minutes after the club's local midnight; close 1440 = 24:00."},
    "club_set_hours": {"idem": "Idempotent in effect (the same schedule again changes nothing).", "note": "p_dry_run=true lists the bookings the change would leave outside the hours; a real call must pass p_ack_bookings = that count or it is refused (bookings_outside_new_hours). Bookings are never changed. A change waits for in-flight bookings and moves, and they for it (WS4 H1, hours_races.sh)."},
    "staff_block_series": {"idem": "Not idempotent: a second identical call is refused (the first series is in the way: series_conflicts).", "note": "p_dry_run=true lists every occurrence and what is in the way; otherwise all or nothing."},
    "staff_end_block_series": {"time": "Removes future occurrences from p_from (club-local date); past ones stay."},
    "staff_book_req": {"idem": "Idempotent by p_request: a retry after a lost answer returns the first outcome; desk_request_outcome(p_request) reads it; desk_withdraw_request cancels a request that did not land."},
    "desk_request_outcome": {"note": "The outcome of a staff_book_req request id (for a lost answer)."},
    "staff_book": {"note": "0.8.0 desk walk-in without a request id; the app should use staff_book_req."},
    "move_booking_priced": {"note": "Pass what the desk's screen showed (seen court/start/end) and the price quote_move gave; refused booking_changed_elsewhere / price_changed if either moved meanwhile."},
    "mark_arrived": {"idem": "Idempotent: a second call returns the first arrival time.", "time": "Only on the booking's own club-local day (not_today)."},
    "mark_no_show": {"time": "Undo window: app setting club090.no_show_undo_hours (proposed 24 h, decision D-N1)."},
    "add_booking_note": {"idem": "Idempotent by p_request: the same request again returns the first note's id; another booking, author or length under it: request_conflict.",
                         "note": "Desk-only: never returned by any player-facing call. 1 to 500 characters after trimming; at most 50 live notes per booking."},
    "booking_notes_list": {"note": "Oldest first; withdrawn or purged notes come without their text (body null) but with who and when."},
    "withdraw_booking_note": {"idem": "Idempotent: withdrawing a withdrawn note does nothing.", "time": "Its author within 24 h (database clock); an owner at any time: too_late_ask_owner otherwise."},
    "register_late_arrival": {"idem": "Idempotent by p_request; a booking already arrived answers its arrival (replayed=true).",
                              "time": "Any time of the booking's own club-local day (not_today otherwise); the time recorded is the registration's, never typed.",
                              "money": "Never moves money: refused money_would_change (nothing kept) if any booking_money figure would differ; a same-day no-show is reversed in the same transaction."},
    "club_staff_close": {"time": "p_day is the club's local date; an owner any of the last 93 days, a manager the D-M1 window, a receptionist their own row today.",
                         "money": "Integer cents; the rows add up to club_period_report for that day (club_staff_close_check)."},
    "club_staff_close_check": {"note": "reconciled=true only when cash, card, refunds, waivers and adjustments of the staff rows equal the club's report."},
    "shorten_booking": {"idem": "Idempotent by p_request; another change under the same id: request_conflict.",
                        "money": "Price as a move of that length (p_expected_price from quote_move). If money collected exceeds the new price: collected_exceeds_new_price, nothing changes (D-SH1: no automatic refund).",
                        "note": "New times inside the old ones (later start, earlier end, or both); a started booking keeps its start. Pass the times the screen showed (stale: booking_changed_elsewhere)."},
    "propose_reschedule": {"idem": "Idempotent by p_request.", "time": "Open until the earliest of p_valid_minutes (default 24 h, 10 min to 72 h), the booking's start and the proposed start.",
                           "money": "Priced as a desk move (p_expected_price from quote_move); collected money above the new price: collected_exceeds_new_price.",
                           "note": "Reserves nothing. Player bookings only (not_player_booking for walk-ins); one open proposal per booking (proposal_open)."},
    "accept_reschedule": {"idem": "Accepting again answers the first outcome (replayed).",
                          "note": "Answers {status: accepted|failed|expired, reason}: failures (slot_taken, price_changed, booking_changed, not_confirmed, paid_length_change, collected_exceeds_new_price, hours) are recorded and leave the booking as it was; only not_authenticated/not_found raise."},
    "my_reschedule_proposals": {"note": "The player's own proposals: open ones and those decided in the last 7 days; an open one past its time shows expired."},
    "record_reception_payment": {"idem": "Idempotent by p_request (with the same booking, amount and method): the first answer, replayed=true. Another amount or method under the same id: request_conflict.",
                                 "money": "Integer cents. p_seen_outstanding_cents and p_seen_ledger_rev are what the desk's screen showed; refused if the booking's money moved meanwhile.", "note": "Cash needs the caller's open drawer (no_open_session); card never names a drawer."},
    "void_reception_payment": {"idem": "Idempotent by p_request: the same void again returns the original void.", "time": "Within 24 h and while its drawer is open; later: too_late_ask_owner / session_closed_ask_owner."},
    "owner_money_entry": {"idem": "Idempotent by p_request (kind, amount, method and reason must match: else request_conflict).", "money": "Integer cents."},
    "open_cash_session": {"money": "Float in integer cents."},
    "close_cash_session": {"money": "Integer cents; returns the difference counted − expected (a non-zero difference needs p_note).",
                           "note": "D2 (12 Dec): a drawer may stay open across midnight; the app reminds the cashier to close it at the end of the shift. D3: cash taken out or put in for anything but a booking is a difference to explain in p_note, never a payment or a refund."},
    "club_cancel_booking": {"note": "E3 (12 Dec): a checked-in booking is refused with arrived_cancel_needs_reason (a database trigger, so it is not in the list read from the body); offer club_cancel_after_arrival to a manager or the owner instead."},
    "club_open_drawers": {"note": "D1 (12 Dec): owner only. Every open drawer of the club with its cashier, opening time and expected cash. The owner's own drawer is in the list too (close it with close_cash_session)."},
    "owner_close_cash_session": {"idem": "p_request is unique per closing: the same request answers the first result with replayed=true.",
                                 "money": "Integer cents. The cashier stays opened_by; the owner is recorded as closed_by, close_kind 'owner', with the reason code and the time; an access-log entry names the cashier. A difference, or the reason 'other', needs p_note.",
                                 "note": "D1 (12 Dec): owner only (forbidden otherwise), never the owner's own drawer (use_own_close). Removing a member's access is never blocked by an open drawer; this is how the owner closes it. A closed drawer cannot change (drawer_closed_immutable)."},
    "drawer_close_reason_codes": {"note": "The reason codes owner_close_cash_session accepts, in display order."},
    "club_cancel_after_arrival": {"idem": "p_request is unique: a replay answers the first result.",
                                  "money": "Club-caused: the court price is no longer owed; what was paid is owed back (refund_due_cents; the owner refunds, E2), an app credit is refunded. Money figures before the cancellation are recorded with the event.",
                                  "note": "E3 (12 Dec): manager or owner only. The booking must be confirmed and checked in (not_arrived, not_confirmed). The reason code is required and recorded. The ordinary cancellations (club_cancel_booking, the player's own) answer arrived_cancel_needs_reason for a checked-in booking."},
    "cancel_after_arrival_reason_codes": {"note": "The reason codes club_cancel_after_arrival accepts, in display order."},
    "club_remove_guest_details": {"note": "P4 (12 Dec): explicit booking selection (p_bookings) and an identity check code (p_identity, removal_identity_codes); without one: identity_not_verified. Manager or owner. Breaking change from the 11 Dec signature (p_identity added); the website is the only caller."},
    "removal_identity_codes": {"note": "How the staff member checked who is asking; recorded as a code, never a document number."},
    "club_money_day": {"time": "p_day is the club's local date.", "money": "Integer cents."},
}

def psql(sql):
    out = subprocess.run(["sudo", "-u", "postgres", "psql", "-X", "-At", "-d", DB, "-c", sql], capture_output=True, text=True, check=True).stdout
    return out

def fetch():
    names = sorted({f for fs in OPS.values() for f in fs})
    rows = json.loads(psql(f"""select coalesce(json_agg(x order by x.name, x.args), '[]') from (
      select p.proname as name, pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result,
             p.provolatile as vol, p.prosecdef as definer, pg_get_functiondef(p.oid) as body,
             has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('anon', p.oid, 'execute') as anon
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
       where p.proname = any(array{names!r}::text[])) x"""))
    helpers = json.loads(psql("""select coalesce(json_object_agg(p.proname, pg_get_functiondef(p.oid)), '{}') from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
       where p.proname in ('require_club_rank', 'club_can', 'require_club_member_rank', 'club_member_can', 'assert_valid_court_slot', 'slot_hours_verdict', 'assert_valid_block', 'assert_club_editor', 'lock_courts',
                           'club_setup_can', 'require_club_setup', 'club_setup_admin_as')"""))
    return names, rows, helpers

CODE = re.compile(r"raise\s+exception\s+'([a-z][a-z0-9_]*)'", re.I)
def codes(body, helpers, seen=None):
    seen = seen or set(); out = set(CODE.findall(body))
    for h, hb in helpers.items():
        if h not in seen and re.search(rf"\b{h}\s*\(", body):
            seen.add(h); out |= codes(hb, helpers, seen)
    if re.search(r"\bslot_hours_verdict\s*\(", body) or "assert_valid_court_slot" in body:
        out |= {"outside_opening_hours", "not_on_grid"}
    return out

RANK = {   # gates decided in the body with club_rank(): read from the drafts, stated here (the generator cannot parse them)
    "club_set_role": "owner (an owner is changed only by a transfer)",
    "club_remove_member": "owner; a manager removes receptionists; anyone may leave",
    "create_club_invitation": "manager+ for a receptionist; owner for a manager",
    "confirm_club_invitation": "the inviter's rank for that role",
    "revoke_club_invitation": "its creator, or an owner",
    "club_invitations_list": "manager+ (a manager sees receptionist invitations only)",
    "request_ownership_transfer": "owner", "cancel_ownership_transfer": "the requesting owner",
    "accept_ownership_transfer": "the member it names", "approve_ownership_transfer": "platform admin",
    "club_period_report": "owner; manager for the last 93 club days (D-M1; outside_money_window beyond)",
    "club_period_totals": "as club_period_report (it reads it)",
    "club_overview": "receptionist+ (money: manager+, the last 93 club days for a manager; owner any day)",
    "club_money_day": "receptionist+ (members only; the last 93 club days for a receptionist or manager, any day for an owner)",
    "club_booking_ledger": "receptionist+ (members only; the booking's club day within the last 93 for a receptionist or manager)",
    "club_customer_bookings": "receptionist+ (members only; paid/owed shown for the last 93 club days, money_hidden otherwise; owner: all)",
    "club_staff_close": "receptionist (own row, today); manager (the last 93 club days); owner (any past day)",
    "club_day_slots": "anyone who can see the club (players included)",
    "club_hours_on": "anyone who can see the club (players included)", "club_hours_week": "anyone who can see the club (players included)",
    "move_booking_priced": "club staff (8-argument form); the 5-argument 0091 form always refuses move_needs_reload",
}
def rank(body, name=None):
    if name in RANK: return RANK[name]
    m = re.findall(r"(?:require_club_rank|club_can|club_rank_at_least|club_rank_may_change|require_club_member_rank|club_member_can|club_member_rank_at_least)\s*\([^,()]+(?:\([^()]*\))?[^,()]*,\s*(\d)\s*\)", body)
    if m: return {"1": "receptionist", "2": "manager", "3": "owner"}[min(m)] + "+"
    # 0153 (onboarding assistance): manager+, or a platform admin on a club not yet approved, for that set-up item
    if re.search(r"\b(club_setup_can|require_club_setup)\s*\(", body): return "manager+ (a platform admin: set-up of a club not yet approved)"
    if re.search(r"\bis_staff_of\s*\(|\bassert_club_editor\s*\(", body): return "club staff"
    if re.search(r"\bauth\.uid\(\)", body): return "signed in"
    return "—"

def render(names, rows, helpers):
    by = {}
    for r in rows: by.setdefault(r["name"], []).append(r)
    missing = [n for n in names if n not in by]
    L = [f"# MatchSlot 0.9.0 — club workspace: the native contract, version {VERSION}",
         "",
         "GENERATED by `supabase/tests/club090/native_contract.py gen` from the local `club090` database (every migration",
         "0001–0135 + drafts 0140–0143, `build.sh`). Do not edit by hand: `native_contract.py check` fails when this file and the",
         "database disagree. Nothing here is applied anywhere; drafts 0140–0143 wait for Paul's 0.9.0 approval.",
         "",
         "## Rules for every operation",
         "",
         "- Called through PostgREST RPC as the signed-in user (`authenticated`); `anon` may execute none of them (column *anon*).",
         "- **Versioning.** This document is version " + VERSION + ". jsonb answers carry `\"v\": 1`. Adding an answer field or an error code",
         "  is a minor version; removing or renaming an argument, a field or a code, or changing a type, is a major version and needs",
         "  a coordinated app release (the app must treat unknown error codes as a generic failure and unknown fields as absent).",
         "- **Errors.** The PostgREST error `message` is the code (lower_snake_case). Listed: every literal code the function raises,",
         "  including those of the guards it calls (`require_club_rank` → `not_authenticated`, `forbidden`; the hours check →",
         "  `outside_opening_hours`, `not_on_grid`). A club the caller is not a member of answers `forbidden`, exactly as a rank too",
         "  low: the app must not tell \"not yours\" from \"not allowed\". Anything else (a constraint, a timeout) is a generic failure.",
         "- **Ranks.** receptionist 1 < manager 2 < owner 3; *min rank* is read from the function body. A platform admin passes",
         "  club READ gates; under decision D-A1 (decided 11 Dec: read-only) it passes no change gate of an approved club and never a money one.",
         "- **Time.** `timestamptz` travels as UTC ISO-8601. Days (`p_day`, `p_from`, `p_to`, `on_date`) are the CLUB's local date",
         "  (`clubs.timezone`, `Asia/Beirut` for every pilot club); minutes (`*_min`) are after the club's local midnight. Show",
         "  times in the club's time zone, never the phone's. Every time decision (today, windows, undo limits) uses the database",
         "  clock.",
         "- **Money.** 0.9.0 operations: integer cents (`*_cents`, bigint), USD. 0.8.0 operations: numeric dollars with at most",
         "  2 decimals (`price_usd`). Never use floating point; convert with `round(usd × 100)` only for display.",
         "- **Idempotency.** Writes that take a request id (`p_request`) may be retried with the same id after a lost answer and",
         "  return the first outcome; a different payload under the same id is `request_conflict`. Writes without one are noted.",
         "- **Concurrency.** Two desks never both succeed on one court and time (exclusion constraint); booking, move, block and",
         "  change of hours serialize per club (WS4 H1); a change of a member's access waits for their running writes.",
         "",
         f"Operations: {len(names)} ({sum(len(v) for v in by.values())} signatures)." + (f" MISSING from the database: {', '.join(missing)}." if missing else ""),
         ""]
    for section, fs in OPS.items():
        L += [f"## {section}", ""]
        for f in fs:
            for r in by.get(f, []):
                c = sorted(codes(r["body"], helpers))
                vol = {"s": "read (stable)", "v": "write (volatile)", "i": "pure"}[r["vol"]]
                L += [f"### `{f}`", "",
                      f"- **Arguments:** `{r['args'] or '(none)'}`",
                      f"- **Answer:** `{r['result']}`",
                      f"- **Kind:** {vol}; min rank: {rank(r['body'], f if not (f == 'move_booking_priced' and r['args'].count(',') < 6) else None)}; executable by authenticated: {'yes' if r['auth'] else 'NO'}; anon: {'YES' if r['anon'] else 'no'}",
                      f"- **Errors:** {', '.join('`' + x + '`' for x in c) if c else '(none raised by name)'}"]
                for k, label in (("idem", "Idempotency"), ("page", "Paging"), ("time", "Time"), ("money", "Money"), ("note", "Note")):
                    if NOTES.get(f, {}).get(k): L.append(f"- **{label}:** {NOTES[f][k]}")
                L.append("")
    return "\n".join(L).rstrip() + "\n", missing

def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "check"
    names, rows, helpers = fetch()
    text, missing = render(names, rows, helpers)
    if mode == "gen":
        open(DOC, "w").write(text); print(f"wrote {os.path.normpath(DOC)}: {len(names)} operations, {len(rows)} signatures" + (f", missing {missing}" if missing else ""))
        return 1 if missing else 0
    cur = open(DOC).read() if os.path.exists(DOC) else ""
    if cur == text and not missing:
        print(f"NATIVE CONTRACT: PASS ({len(names)} operations, {len(rows)} signatures match the database)"); return 0
    import difflib
    sys.stdout.writelines(list(difflib.unified_diff(cur.splitlines(True), text.splitlines(True), "committed", "database"))[:80])
    print("NATIVE CONTRACT: FAIL (the committed document and the database differ)"); return 1

sys.exit(main())
