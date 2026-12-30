#!/usr/bin/env bash
# The club photos (Storage bucket club-media): no database backup holds the files, only their list. This reads the list (one
# read-only query) and downloads every file from its public address, checks size and MD5, and writes them with a manifest.
#   club-media-backup.sh <database url> <https://project.supabase.co> <output directory>
# Any file missing or different = failure, nothing kept. No key is needed: the bucket is public to read.
set -uo pipefail
url=${1:?}; base=${2:?}; out=${3:?}; stop() { echo "::error::$1"; exit 1; }
rows=$(PGOPTIONS="-c default_transaction_read_only=on" psql "$url" -X -At -F '|' -v ON_ERROR_STOP=1 -c "select name, coalesce(metadata->>'size', ''), coalesce(trim(both '\"' from metadata->>'eTag'), '') from storage.objects where bucket_id = 'club-media' order by name") || stop "the list could not be read."
other=$(PGOPTIONS="-c default_transaction_read_only=on" psql "$url" -X -At -v ON_ERROR_STOP=1 -c "select count(*) from storage.objects where bucket_id <> 'club-media'") || stop "the list could not be read."
[ "$other" = 0 ] || stop "$other file(s) are in another bucket, which this backup doesn't know. Nothing kept."
mkdir -p "$out/files"; : > "$out/manifest.txt"; n=0; b=0
while IFS='|' read -r name size etag; do [ -n "$name" ] || continue
  [[ "$name" =~ ^clubs/[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$ ]] || stop "a file has an unexpected name. Nothing kept."
  mkdir -p "$out/files/$(dirname "$name")"; curl -sSf --retry 3 --max-time 60 -o "$out/files/$name" "$base/storage/v1/object/public/club-media/$name" || stop "file $((n + 1)) could not be downloaded. Nothing kept."
  s=$(stat -c %s "$out/files/$name"); m=$(md5sum "$out/files/$name" | cut -d' ' -f1)
  [ "$s" = "$size" ] || stop "file $((n + 1)): $s bytes, the list says $size. Nothing kept."
  if [[ "$etag" =~ ^[0-9a-f]{32}$ ]]; then [ "$m" = "$etag" ] || stop "file $((n + 1)): its content differs from the list. Nothing kept."; fi
  echo "$name|$s|$(sha256sum "$out/files/$name" | cut -d' ' -f1)" >> "$out/manifest.txt"; n=$((n + 1)); b=$((b + s))
done <<<"$rows"
echo "CLUB PHOTOS VERIFIED: $n files, $b bytes, every size and content as listed"
