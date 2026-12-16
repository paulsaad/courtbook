#!/usr/bin/env bash
# 0152 "Report this club" (Paul, 16 Dec). LOCAL ONLY: a scratch copy of courtbook_test (all migrations, 0152 included).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/club_reports.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club_reports_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
[ "$($PSQL -X -At -d $T -c "select pg_get_constraintdef(oid) like '%club%' from pg_constraint where conname = 'reports_target_kind_check'")" = t ] || { echo "the template lacks 0152"; exit 2; }
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | sed 's/^ERROR: *//' | head -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
mk() { db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@rep.test') returning id"; }
P=$(mk player1); S=$(mk staff1); ADM=$(mk admin1); db "update profiles set roles = '{player,admin}' where id = '$ADM'" >/dev/null
db "update profiles set rules_accepted_at = now() where id in ('$P', '$S', '$ADM')" >/dev/null
C=$(db "insert into clubs (name, slug, active, description) values ('Report Courts', 'report-courts', true, 'Four courts') returning id")
H=$(db "insert into clubs (name, slug, active) values ('Hidden Courts', 'hidden-courts', false) returning id")
db "insert into club_staff (club_id, profile_id, role) values ('$C', '$S', 'manager')" >/dev/null

R=$(as "$P" "select report_content('club', '$C', 'inappropriate', 'not a real venue')")
ok "C1 a player reports a published club: one open report, kind club, no person named, the club's address kept for the admin" \
   "$( [ "$(db "select target_kind || '|' || coalesce(profile_id::text, 'none') || '|' || (snapshot like 'Report Courts · /club/report-courts%')::text from reports where target_key = '$C'")" = "club|none|true" ] && echo yes)" "$R / $(db "select target_kind, profile_id, snapshot from reports where target_key = '$C'")"
as "$P" "select report_content('club', '$C', 'spam', null)" >/dev/null
as "$P" "select report_content('club', '$C', 'danger', 'threats at the desk')" >/dev/null
ok "C2 reporting again changes nothing, except escalating to danger (the existing rule)" \
   "$( [ "$(db "select count(*) || '|' || max(reason) from reports where target_key = '$C'")" = "1|danger" ] && echo yes)" "$(db "select count(*), max(reason) from reports where target_key = '$C'")"
R=$(as "$P" "select report_content('club', '$H', 'spam', null)"); R2=$(as "$P" "select report_content('club', gen_random_uuid(), 'spam', null)")
ok "C3 an unpublished or unknown club cannot be reported (not_found)" "$(has "$R" not_found && has "$R2" not_found && echo yes)" "$R / $R2"
R=$(as "$S" "select report_content('club', '$C', 'spam', null)")
ok "C4 the club's own staff cannot report it (bad_target)" "$(has "$R" bad_target && echo yes)" "$R"
R=$(anon "select report_content('club', '$C', 'spam', null)")
ok "C5 signed out: refused" "$(has "$R" 'permission denied' && echo yes)" "$R"
L=$(as "$ADM" "select count(*) from admin_reports('open') where target_kind = 'club'"); L2=$(as "$P" "select count(*) from admin_reports('open')")
RID=$(db "select id from reports where target_kind = 'club' and status = 'open' limit 1")
SL=$(as "$ADM" "select club_slug from admin_report_clubs(array['$RID']::uuid[])")
ok "C6b the admin page reaches the club through the report's own club id (admin_report_clubs), not its text; a player cannot use it" "$( [ "$SL" = report-courts ] && has "$(as "$P" "select * from admin_report_clubs(array['$RID']::uuid[])")" forbidden && echo yes)" "$SL"
db "update clubs set name = 'Renamed Courts', slug = 'renamed-courts' where id = '$C'" >/dev/null
SL=$(as "$ADM" "select club_slug from admin_report_clubs(array['$RID']::uuid[])")
ok "C6c after the club is renamed, the report still leads to it (the snapshot keeps the old text)" "$( [ "$SL" = renamed-courts ] && echo yes)" "$SL"
ok "C6 the admin reports page lists it; a player cannot read reports" "$( [ "$L" = 1 ] && has "$L2" forbidden && echo yes)" "$L / $L2"
RID=$(db "select id from reports where target_key = '$C'")
R=$(as "$ADM" "select admin_resolve_report('$RID', 'actioned', 'club hidden after a call')")
ok "C7 resolved through the existing workflow (actioned, logged)" "$( [ "$(db "select status from reports where id = '$RID'")" = actioned ] && echo yes)" "$R"

# ---- WS7 (16 Dec night): forgery, other people's reports, flooding, every staff role
R1=$(as "$P" "insert into reports (reporter_id, target_kind, target_key, reason, snapshot) values ('$ADM', 'club', '$C', 'spam', 'forged') returning id")
R2=$(as "$P" "select count(*) from reports"); R3=$(as "$P" "update reports set reporter_id = '$P' returning id")
ok "C8 a player cannot write a report under someone else's name, read reports, or change them, through the table directly" \
   "$(echo "$R1$R3" | grep -qE 'permission denied|row-level security' && echo "$R2" | grep -qE '^0$|permission denied' && [ "$(db "select count(*) from reports where snapshot = 'forged'")" = 0 ] && echo yes)" "$R1 / $R2 / $R3"
ARGS=$(db "select pg_get_function_arguments('report_content(text,uuid,text,text)'::regprocedure)")
ok "C9 report_content takes no reporter: the report is always the caller's" \
   "$( ! echo "$ARGS" | grep -qi reporter && [ "$(db "select count(*) from reports where target_key = '$C' and reporter_id <> '$P'")" = 0 ] && echo yes)" "$ARGS"
REC=$(mk reception1); OWN2=$(mk owner1)
db "insert into club_staff (club_id, profile_id, role) values ('$C', '$REC', 'receptionist'), ('$C', '$OWN2', 'owner')" >/dev/null
R1=$(as "$REC" "select report_content('club', '$C', 'spam', null)"); R2=$(as "$OWN2" "select report_content('club', '$C', 'spam', null)")
ok "C10 reception and the owner cannot report their own club either (bad_target), called directly" "$(has "$R1" bad_target && has "$R2" bad_target && echo yes)" "$R1 / $R2"
P2=$(mk player2); db "update profiles set rules_accepted_at = now() where id = '$P2'" >/dev/null
for i in $(seq 1 15); do as "$P2" "select report_content('club', '$C', 'spam', 'again $i')" >/dev/null & done; wait
ok "C11 flooding: one player reporting the same club 15 times at once leaves ONE open report" \
   "$( [ "$(db "select count(*) from reports where target_key = '$C' and reporter_id = '$P2' and status = 'open'")" = 1 ] && echo yes)" "$(db "select count(*) from reports where target_key = '$C' and reporter_id = '$P2'")"
db "insert into reports (reporter_id, target_kind, target_key, reason, snapshot) values ('$P', 'player', '$P2', 'spam', 'x')" >/dev/null
OTHER=$(db "select coalesce(string_agg(quote_literal(id), ','), '') from reports where target_kind <> 'club'")
NC=$(as "$ADM" "select count(*) from admin_report_clubs(array[$OTHER]::uuid[])")
ok "C12 the admin club lookup answers only club reports (none for other kinds); players are refused (C6b)" "$( [ -n "$OTHER" ] && [ "$NC" = 0 ] && echo yes)" "$NC / $OTHER"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "CLUB REPORTS (0152): PASS" || { echo "CLUB REPORTS (0152): FAIL"; exit 1; }
