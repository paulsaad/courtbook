#!/usr/bin/env bash
# WS7 (Main, 13 Dec): the independent acceptance of Aux's lost-response mechanism (reviewed at 2881a8ee) holds only while
# these four files are byte-identical to the reviewed ones. Read-only; needs nothing but git.
#   bash docs/release/ws7/verify-lost-response-files.sh <ref>      e.g. origin/cand/090-app-p11, a tag, a commit
# Exit 0: all four unchanged (acceptance carries over). Exit 1: at least one changed or missing: a NEW independent
# security review is required; the old acceptance does not carry over.
set -u
REF=${1:?usage: verify-lost-response-files.sh <git ref>}
git rev-parse -q --verify "$REF^{commit}" >/dev/null || { echo "unknown ref: $REF"; exit 2; }
# path | git blob id at 2881a8ee | sha256 of the file bytes at 2881a8ee
EXPECT='mobile/lib/testFaults.ts|c42ac1d74d910cf6a83b0af417629ad5cba00016|ff5f297c2a1229a51ee753f401d53c6b73085e7302706a071dd73440c34e3f02
mobile/lib/pendingReservation.ts|e9f8fa34f5d96414c6aa95526f6cedaa013a35a7|072a3a898ee098ec6b2fea02646ecda940a60c02b198d7368b3bac2b53bc9a97
mobile/lib/testBuild.ts|ad42c4dbf2a21bd5dbe8bb011757195e78ff568a|a9d92766f16c8ceaaf57034814554a0a51e52c3b90f7a05b3b9c9b7011c50a1e
mobile/lib/appIdentity.ts|c4cc01a94610b9d7ec2692a993d6d3822a9fc06b|436248220aecbabd1119cc8ec0bf5d1459317e68ec92ee37a46e78aa2e2b3cd0'
bad=0; seen=0
while IFS='|' read -r path blob sha; do
  seen=$((seen+1))
  got=$(git rev-parse -q --verify "$REF:$path" 2>/dev/null || true)
  if [ -z "$got" ]; then echo "MISSING  $path"; bad=1; continue; fi
  gsha=$(git cat-file blob "$got" | sha256sum | cut -c1-64)
  if [ "$got" = "$blob" ] && [ "$gsha" = "$sha" ]; then echo "same     $path  ${got:0:8}  sha256 ${gsha:0:16}…"
  else echo "CHANGED  $path  ${got:0:8} (reviewed ${blob:0:8})"; bad=1; fi
done <<< "$EXPECT"
# WS10 (14 Dec): never report success unless exactly the four files were checked (an edited or empty list must fail)
[ "$seen" -eq 4 ] || { echo "CHECKED $seen FILES, NOT 4: the expected list is damaged"; bad=1; }
c=$(git rev-parse --short=8 "$REF^{commit}")
[ $bad -eq 0 ] && echo "LOST-RESPONSE FILES at $c: UNCHANGED — the 13 Dec acceptance carries over" \
               || { echo "LOST-RESPONSE FILES at $c: CHANGED — new independent security review required"; exit 1; }
