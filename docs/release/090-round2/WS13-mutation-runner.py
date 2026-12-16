# WS13 round 2: mutation testing. Each mutant: one exact replacement in app code; the named suites are run; the mutant
# is KILLED if any test fails. The file is restored after each mutant (git checkout), also on error.
import subprocess, json, sys, os
ROOT = "/tmp/fp1/mobile"
LOCAL = {"LOCAL_DB": "club090_aux"}
M = [
 # booking
 ("B1 reserve: accept a success whatever money it was recorded at", "lib/reserve.ts", "if (ans?.kind === \"reserved\" && sameMoney(ans.value.recorded, quote)) return ans;", "if (ans?.kind === \"reserved\") return ans;", ["__tests__/reserve.test.ts"]),
 ("B2 reserve: a refusal after a lost answer counts as 'not booked'", "lib/reserve.ts", "mayHaveCommitted && (r.kind === \"refused\" || r.kind === \"price_changed\")", "false && (r.kind === \"refused\" || r.kind === \"price_changed\")", ["__tests__/reserve.test.ts"]),
 ("B3 reserve: a rejected session on a retry counts as 'not booked'", "lib/reserve.ts", "return n === 0 ? { kind: \"refused\", failure: last } : { kind: \"uncertain\", failure: last };", "return { kind: \"refused\", failure: last };", ["__tests__/reserve.test.ts"]),
 ("B4 walk-in check: a request row without a booking counts as landed", "lib/desk/walkIn.ts", "rows && rows.length > 0 && rows[0].booking_id ? \"landed\"", "rows && rows.length > 0 ? \"landed\"", ["__tests__/desk.test.ts", "__tests__/localdbBooking.test.ts"]),
 # permission
 ("P1 money totals for receptionists", "lib/desk/access.ts", "money_totals: 2, reports: 2", "money_totals: 1, reports: 2", ["__tests__/desk.test.ts", "__tests__/deskAccess.test.tsx"]),
 ("P2 a refusal is not recognised as lost access", "lib/desk/access.ts", "export function isAccessRefusal(error: unknown): boolean {", "export function isAccessRefusal(error: unknown): boolean {\n  return false;", ["__tests__/deskLivePoller.test.ts", "__tests__/deskAccess.test.tsx", "__tests__/localdbRevokeBackground.test.ts"]),
 ("P3 cache kept across accounts", "lib/session.tsx", "return previous !== undefined && previous !== next;", "return false;", ["__tests__/session.test.tsx", "__tests__/accountIsolation.test.tsx"]),
 # messaging
 ("C1 late older thread copy applied", "lib/chat.ts", "return shown !== null && (got === null || got < shown) ? now! : next;", "return next;", ["__tests__/chat.test.tsx", "__tests__/localdbChatEndurance.test.ts"]),
 ("C2 duplicate id (23505) treated as a failure", "lib/chat.ts", "const dup = (error as { code?: unknown } | null)?.code === \"23505\";", "const dup = false;", ["__tests__/chat.test.tsx", "__tests__/localdbGames.test.ts"]),
 ("C3 incremental read drops what is on screen", "lib/chat.ts", "if (!full) for (const m of current) if (!m.local) seen.set(m.id, m);", "", ["__tests__/chat.test.tsx", "__tests__/localdbChatEndurance.test.ts"]),
 # finance
 ("F1 payment sent before it is stored on the phone", "lib/desk/payments.ts", None, None, []),
 ("F2 a payment decision settles even when uncertain", "lib/desk/payments.ts", "if (out.kind !== \"uncertain\") await settlePayment", "await settlePayment", ["__tests__/deskPayments.test.ts"]),
 ("F3 send without the screen's ledger revision", "lib/desk/payments.ts", "if (!resend && !(Number.isInteger(d.rev) && (d.rev as number) >= 0)) return", "if (false) return", ["__tests__/deskPayments.test.ts"]),
 ("B5 walk-in check: an empty answer counts as landed", "lib/desk/source.ts", "(d) => (Array.isArray(d) && d.length > 0 && (d[0] as { booking_id?: string }).booking_id ? \"landed\" : \"not_received\")", "(d) => (Array.isArray(d) ? \"landed\" : \"not_received\")", ["__tests__/desk.test.ts", "__tests__/localdbBooking.test.ts"]),
 ("F4 payment sent although the phone could not store it first", "lib/desk/payments.ts", "    return { kind: \"not_sent\", text: \"This phone couldn't save the payment before sending it, so nothing was sent. Try again.\" };\n  }", "    b = { kind: \"ok\", p: { id: draftId, booking: d.booking, cents: d.cents, method: d.method, seen: d.seen, rev: d.rev ?? null, at: now, tries: 1 } } as never;\n  }", ["__tests__/deskPayments.test.ts"]),
]
sel = sys.argv[1:] or None
out = []
for name, f, old, new, tests in M:
    if old is None: continue
    if sel and name.split()[0] not in sel: continue
    p = os.path.join(ROOT, f); s = open(p).read()
    if s.count(old) != 1:
        out.append({"mutant": name, "result": f"NOT APPLIED ({s.count(old)} matches)"}); continue
    tests = [t for t in tests if os.path.exists(os.path.join(ROOT, t))]
    try:
        open(p, "w").write(s.replace(old, new))
        env = {**os.environ, **LOCAL, "ROUNDS": "1"}
        try:
            r = subprocess.run(["npx", "jest", "-w", "1", "--testTimeout", "60000", *tests], cwd=ROOT, env=env, capture_output=True, text=True, timeout=400)
            tail = [l for l in (r.stdout + r.stderr).splitlines() if l.startswith("Tests:")]
            out.append({"mutant": name, "file": f, "suites": tests, "result": "KILLED" if r.returncode else "SURVIVED", "tests": tail[-1] if tail else "?"})
        except subprocess.TimeoutExpired:
            subprocess.run(["pkill", "-f", "jest -w 1 --testTimeout 60000"])
            out.append({"mutant": name, "file": f, "suites": tests, "result": "KILLED (suite never finished: 400 s)", "tests": "-"})
    finally:
        open(p, "w").write(s)
    print(json.dumps(out[-1]), flush=True)
json.dump(out, open("/tmp/campaign/r2/WS13-mutants.json", "w"), indent=1)
