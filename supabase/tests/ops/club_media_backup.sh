#!/usr/bin/env bash
# club-media-backup.sh against a local list and file server. LOCAL ONLY:  sudo -u postgres bash supabase/tests/ops/club_media_backup.sh
set -u; cd "$(dirname "$0")/../../.."; T=club_photos_t; W=$(mktemp -d); bad=0; S=.github/scripts/club-media-backup.sh
psql -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T" >/dev/null 2>&1; q() { psql -X -q -At -d $T -c "$1"; }
q "create schema storage; create table storage.objects (bucket_id text, name text, metadata jsonb)"
d=storage/v1/object/public/club-media/clubs/11111111-1111-4111-8111-111111111111; mkdir -p "$W/$d"
for i in 1 2 3; do f=2222222$i-2222-4222-8222-222222222222.webp; head -c $((1000 * i)) /dev/urandom > "$W/$d/$f"; q "insert into storage.objects values ('club-media', 'clubs/11111111-1111-4111-8111-111111111111/$f', jsonb_build_object('size', $((1000 * i)), 'eTag', '\"$(md5sum "$W/$d/$f" | cut -d' ' -f1)\"'))"; done
python3 -m http.server 8098 --bind 127.0.0.1 -d "$W" >/dev/null 2>&1 & P=$!; trap 'kill $P; psql -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1; rm -rf "$W"' EXIT; sleep 1
run() { rm -rf "$W/out"; bash $S "dbname=$T" http://127.0.0.1:8098 "$W/out" 2>&1; }; want() { if grep -qF "$3" <<<"$2"; then echo "ok   $1"; else echo "FAIL $1: $2"; bad=1; fi; }
want "three files, verified" "$(run)" "VERIFIED: 3 files, 6000 bytes"; [ "$(wc -l < "$W/out/manifest.txt")" = 3 ] || { echo "FAIL manifest"; bad=1; }
f=$W/$d/22222221-2222-4222-8222-222222222222.webp; cp "$f" "$W/k"; printf 'x' | dd of="$f" bs=1 conv=notrunc 2>/dev/null; want "changed content is refused" "$(run)" "content differs"; cp "$W/k" "$f"
mv "$f" "$W/k2"; want "a missing file is refused" "$(run)" "could not be downloaded"; mv "$W/k2" "$f"
q "insert into storage.objects values ('something-else', 'a', '{}')"; want "another bucket is noticed" "$(run)" "another bucket"; q "delete from storage.objects"; want "no files yet" "$(run)" "VERIFIED: 0 files"
[ $bad = 0 ] && echo "CLUB PHOTOS BACKUP: PASS" || { echo "CLUB PHOTOS BACKUP: FAIL"; exit 1; }
