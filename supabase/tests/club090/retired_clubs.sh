#!/usr/bin/env bash
# Paul, 13 Dec: a retired device-test fixture club is in no normal club list, discovery or selection, for any caller,
# while history stays. Tripoli (a published demo club with staff, a coach, a favourite, an open game and player bookings)
# is retired in a scratch copy of club090; every list is read before and after. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/retired_clubs.sh
#   CONTROL=gate    club_visible_to_me without the retired check      → F4 G1 G2 must FAIL (an admin's lists; a player's are
#                   already closed by the club being unpublished)
#   CONTROL=picker  my_clubs without the retired check                → S1 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_retired
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role ${3:-authenticated}; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" | cut -c1-60 || echo "$o" | tail -1; }; }
anon() { $PSQL -X -q -At -d $T -c "set role anon;" -c "$1" 2>&1 | tail -1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
. supabase/tests/lib/mutate.sh
case "${CONTROL:-}" in
  gate)   mutate_fn $T club_visible_to_me "select not exists (select 1 from clubs r where r.id = p_club and r.fixture_retired_at is not null)" "select true" ;;
  picker) mutate_fn $T my_clubs "and c.fixture_retired_at is null" "and true" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
mutation_required
MAN=c9000000-0000-4000-8000-00000000a002; OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005
V=c9000000-0000-4000-8000-00000000a006; P1=c9000000-0000-4000-8000-0000000b0001
TRI=c9000000-0000-4000-8000-0000000c0002; CED=c9000000-0000-4000-8000-0000000c0001
q "insert into app_settings (key, value) values ('hide_demo_clubs', 'false') on conflict (key) do update set value = 'false'" >/dev/null
HP=$(q "select player_id from bookings where club_id = '$TRI' and player_id is not null order by start_at desc limit 1")
HB=$(q "select count(*) from bookings where club_id = '$TRI' and player_id = '$HP'")
COACH=$(q "insert into coaches (profile_id, sports, price_usd, whatsapp) values ('$P1', '{tennis}', 30, '+96170555111') returning id")
q "insert into coach_clubs (coach_id, club_id, status) values ('$COACH', '$TRI', 'approved'), ('$COACH', '$CED', 'approved')" >/dev/null
q "insert into club_favourites (profile_id, club_id) values ('$V', '$TRI'), ('$V', '$CED'), ('$ADM', '$TRI')" >/dev/null
q "insert into matches (club_id, sport, organizer_id, start_at, end_at) values ('$TRI', 'tennis', '$P1', now() + interval '2 days', now() + interval '2 days 1 hour')" >/dev/null
DISC() { as $1 "select count(*) filter (where club_id = '$TRI') from club_discovery(null, null, null, null)"; }
FAV()  { as $1 "select count(*) filter (where club_id = '$TRI') from my_favourite_clubs()"; }
OPEN() { as $1 "select count(*) filter (where club_id = '$TRI') from open_matches(null, null, null, null, null, null, 50)"; }
BOARD(){ as $1 "select count(*) from match_board('$TRI', 7)"; }
PICK() { as $1 "select count(*) filter (where club_id = '$TRI') from my_clubs()"; }

chk "B1 before: Tripoli in discovery (player, admin), favourites, open games, the board, the staff picker" \
    "$(DISC $V)|$(DISC $ADM)|$(FAV $V)|$(OPEN $V)|$(BOARD $V)|$(PICK $OTH)|$(PICK $MAN)" "1|1|1|1|1|1|1"
q "update clubs set active = false, fixture_generation = 'dfx-090-club.1-g97', fixture_retired_at = now() where id = '$TRI'" >/dev/null
chk "R0 retired (fixture mark set, unpublished)" "$(q "select fixture_retired_at is not null and not active from clubs where id = '$TRI'")" "t"

chk "A1 public discovery: not listed"                        "$(anon "select count(*) filter (where club_id = '$TRI') from club_discovery(null, null, null, null)")" "0"
chk "A2 signed-in discovery: not listed for a player or an admin" "$(DISC $V)|$(DISC $ADM)" "0|0"
chk "S1 staff picker: not offered to its former staff"        "$(PICK $OTH)|$(PICK $MAN)" "0|0"
chk "S2 the other club stays in the picker"                   "$(as $MAN "select count(*) filter (where club_id = '$CED') from my_clubs()")" "1"
chk "F1 favourites: not listed (the favourite row is kept)"   "$(FAV $V)|$(q "select count(*) from club_favourites where club_id = '$TRI'")" "0|2"
chk "F2 favourites: cannot be chosen again"                   "$(as $V "select set_club_favourite('$TRI', true)")" "ERR club_not_found"
chk "F4 an admin's favourite: not listed, cannot be chosen"   "$(FAV $ADM)|$(as $ADM "select set_club_favourite('$TRI', true)")" "0|ERR club_not_found"
chk "F3 the other favourite stays"                            "$(as $V "select count(*) filter (where club_id = '$CED') from my_favourite_clubs()")" "1"
chk "G1 open games: its game is not offered (player, admin)"  "$(OPEN $V)|$(OPEN $ADM)" "0|0"
chk "G2 the club's game board is empty (player, admin)"       "$(BOARD $V)|$(BOARD $ADM)" "0|0"
chk "C1 coach associations: Tripoli left off the coach page, Cedars kept" \
    "$(as $V "select jsonb_array_length(clubs) || '|' || (clubs::text like '%tripoli%') from coach_card('$COACH')")" "1|false"
chk "D1 direct table reads: the club row and its courts, for a player and an admin" \
    "$(as $V "select (select count(*) from clubs where id = '$TRI') || '|' || (select count(*) from courts where club_id = '$TRI')")|$(as $ADM "select (select count(*) from clubs where id = '$TRI') || '|' || (select count(*) from courts where club_id = '$TRI')")" "0|0|0|0"
chk "H1 history: a player's bookings there are all still theirs to read" "$(as $HP "select count(*) from bookings where club_id = '$TRI' and player_id = '$HP'")" "$HB"
HA=$(q "select count(*) from bookings b where b.club_id = '$TRI' and b.player_id = '$HP' and b.status in ('confirmed', 'cancelled', 'no_show')")
chk "H2 history: the agenda still lists that player's bookings there" "$(as $HP "select count(*) from my_agenda() where club_slug = 'tripoli-tennis' and kind = 'booking'")" "$HA"
chk "H3 nothing deleted: bookings, game, favourite, coach link, staff rows" \
    "$(q "select (select count(*) > 0 from bookings where club_id = '$TRI') || '|' || (select count(*) from matches where club_id = '$TRI') || '|' || (select count(*) from club_favourites where club_id = '$TRI' and profile_id = '$V') || '|' || (select count(*) from coach_clubs where club_id = '$TRI') || '|' || (select count(*) > 0 from club_staff where club_id = '$TRI')")" "true|1|1|1|true"
chk "P1 a published club is unaffected (Cedars in discovery for a player)" "$(as $V "select count(*) filter (where club_id = '$CED') from club_discovery(null, null, null, null)")" "1"
echo "retired_clubs: $((n-fails)) of $n"
[ $fails -eq 0 ] && echo "RETIRED CLUBS: PASS" || { echo "RETIRED CLUBS: FAIL"; exit 1; }
