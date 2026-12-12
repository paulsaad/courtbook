#!/usr/bin/env bash
# The Android Google Maps key of one EAS environment, for the native-fingerprint gates of an UPDATE (13 Dec).
#   k=$(bash ../.github/scripts/maps-key.sh "$EAS_ENV")      (from mobile/)
# Why: the key is part of the Android native configuration (app.config.ts withMapsKey), so it is part of the native
# fingerprint. EAS builds see it (EAS environment, visibility "sensitive"); a GitHub job does not. Without it here, the
# update's fingerprint would be computed for a KEYLESS app and differ from every keyed build (an update refused for no
# reason), or, worse, match a keyless build while the update was meant for keyed ones.
# Prints the key's value on stdout and nothing else (empty when the environment has none). Never echo it: the caller
# masks it (::add-mask::) before exporting it. `eas env:pull` writes plaintext and sensitive values (secret ones are
# left out, which is why the key must be "sensitive"; MAPS-KEYS-090.md).
set -euo pipefail
env_name=${1:?EAS environment}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
eas env:pull "$env_name" --path "$d/app.env" --non-interactive >/dev/null
v=$(sed -n 's/^MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY=//p' "$d/app.env" | head -1)
v=${v#\"}; v=${v%\"}
printf '%s' "$v"
