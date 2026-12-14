#!/usr/bin/env bash
# Main's independent controls (WS7, 13 Dec) for mobile/lib/testFaults.ts at a given checkout. LOCAL ONLY; restores by hash.
set -u
cd "${1:?mobile dir}"
F=lib/testFaults.ts; SAVE=$(mktemp); cp "$F" "$SAVE"; H=$(sha256sum "$F" | cut -d' ' -f1)
restore() { cp "$SAVE" "$F"; [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$H" ] || { echo "RESTORE FAILED"; exit 9; }; }
trap 'restore; rm -f "$SAVE"' EXIT
T="__tests__/testFaults.test.ts __tests__/testBuild.test.tsx __tests__/testFaultStrip.test.tsx"
rc=0
control() {
  case " ${ONLY:-$1} " in *" $1 "*) ;; *) return;; esac
  case " ${ONLY:-$1} " in *" $1 "*) ;; *) return;; esac
  restore; perl -0pi -e "$2" "$F"
  if cmp -s "$F" "$SAVE"; then echo "M-CONTROL $1: NOT APPLIED"; rc=1; return; fi
  if npx jest $T > /tmp/mc-$1.log 2>&1; then echo "M-CONTROL $1: NOT CAUGHT ($3)"; rc=1; else echo "M-CONTROL $1: CAUGHT ($3; failing: $(grep -cE '^  ● ' /tmp/mc-$1.log))"; fi
}
control M1 's/let available = installedVariant === "staging";/let available = installedVariant !== "production";/' "unknown variant (null) treated as available"
control M2 's/ \|\| !\/\@courtbook\\\.test\$\/i\.test\(user\?\.email \?\? ""\)//' "fixture email not checked (id alone)"
control M3 's/await real\(a\); \/\/ really sent/\/\/ await real(a); \/\/ really sent/' "answer-lost does not really send (booking silently missing)"
control M4 's/if \(!available && f !== "off"\) return false;//' "setFault ignores availability"
control M5 's/if \(!g\.ok\) \{ refusal = REFUSAL_WORDS\[g\.why\]; listeners\.forEach\(\(l\) => l\(\)\); return real\(a\); \}/if (!g.ok) { refusal = REFUSAL_WORDS[g.why]; listeners.forEach((l) => l()); return noAnswer("x"); }/' "non-fixture reservation dropped instead of sent"
control M6 's/try \{ g = await gate\(a\.clubId\); \} catch \{ g = \{ ok: false, why: "club" \}; \}/try { g = await gate(a.clubId); } catch { g = { ok: true }; }/' "gate error treated as pass (fail open)"
restore
echo "MAIN CONTROLS: rc=$rc"
