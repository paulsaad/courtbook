import { BUNDLE_ID } from "../lib/variant";
import { NOT_CONFIRMED_NOTE as SHARED_NOT_CONFIRMED } from "@shared/checkoutTerms";
import { variantFromAppId } from "../lib/variant";
import { CHECKING_MESSAGE, NOT_CONFIRMED_NOTE, UNEXPECTED_REFUSAL, FEE_REFUNDED, REFUND_DUE_CANCELLED } from "../lib/feePayment";
import {
  FEE_TERMS, PAYMENT_SERVER, PAYMENT_SERVER_BY_APP, afterReserve, feeCancelNote, feeLine, keepKeyAfterStart, keepKeyAfterStatus, payView, paymentConfig,
  readStart, readStatus, reservableInApp, safePaymentPage, startProblem, UNSAFE_PAGE, HOLD_ENDED_UNCERTAIN, releaseOutcome, type PaymentStatus } from "../lib/feePayment";
import { PayController, paymentStorageKey, type PayDeps } from "../lib/payController";
import { HELD_LABEL, reserveButton } from "../lib/reserveButton";
// Node's own modules (Jest runs in Node; the app's type settings have no Node types).
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const __dirname: string;
const nodeRequire = require;

const status = (over: Partial<PaymentStatus> = {}): PaymentStatus => ({
  state: "awaiting_payment", bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: null, attempt: null, attemptsLeft: 3, refundsDue: 0, noFeeTaken: false, ...over,
});

describe("G: the feature is off unless a build turns it on, and each app talks only to its own server", () => {
  it("off without EXPO_PUBLIC_FEE_PAYMENTS=1 exactly", () => {
    for (const f of [undefined, "", "0", "true", "yes", " 1", "1 "]) expect(paymentConfig(BUNDLE_ID.production, f, undefined)).toEqual({ enabled: false, reason: "off" });
  });
  it("the staging app → the staging server only; the live app → the live server only; unknown apps → off", () => {
    expect(paymentConfig(BUNDLE_ID.staging, "1", undefined)).toEqual({ enabled: true, server: PAYMENT_SERVER.staging, variant: "staging" });
    expect(paymentConfig(BUNDLE_ID.production, "1", undefined)).toEqual({ enabled: true, server: PAYMENT_SERVER.production, variant: "production" });
    expect(paymentConfig("com.example.fake", "1", undefined)).toEqual({ enabled: false, reason: "unknown-app" });
    // a development server given to a native build is ignored: it can never redirect an installed app
    expect(paymentConfig(BUNDLE_ID.production, "1", "http://localhost:3000")).toMatchObject({ server: PAYMENT_SERVER.production });
    expect(PAYMENT_SERVER.staging).not.toEqual(PAYMENT_SERVER.production);
    for (const s of Object.values(PAYMENT_SERVER)) expect(s).toMatch(/^https:\/\/[a-z0-9.-]+$/);
  });
  it("round 5 (3 Dec): MatchSlot origins by installed identifier; CourtBook installs keep theirs; environments never cross", () => {
    expect(PAYMENT_SERVER_BY_APP["app.matchslot.mobile"]).toEqual({ variant: "production", server: "https://matchslot.app" });
    expect(PAYMENT_SERVER_BY_APP["app.courtbook.mobile"]).toEqual({ variant: "production", server: "https://courtbook-three.vercel.app" });
    // 4 Dec: staging.matchslot.app serves the API without Vercel's login page; both staging installs use it
    expect(PAYMENT_SERVER_BY_APP["app.matchslot.mobile.staging"]).toEqual({ variant: "staging", server: "https://staging.matchslot.app" });
    expect(PAYMENT_SERVER_BY_APP["app.courtbook.mobile.staging"]).toEqual({ variant: "staging", server: "https://staging.matchslot.app" });
    for (const [id, e] of Object.entries(PAYMENT_SERVER_BY_APP)) {
      expect([id, e.server.startsWith("https://")]).toEqual([id, true]);
      if (e.variant === "staging") for (const live of Object.values(PAYMENT_SERVER_BY_APP).filter((x) => x.variant === "production")) expect(e.server).not.toBe(live.server);
    }
    // an identifier this build's variant rules don't know stays off, even if it has a server here
    const known = (id: string) => paymentConfig(id, "1", undefined).enabled;
    for (const id of Object.keys(PAYMENT_SERVER_BY_APP)) expect(known(id)).toBe(variantFromAppId(id) === PAYMENT_SERVER_BY_APP[id].variant);
  });
  it("outside a native build: only a plain localhost http origin; missing or anything else → off", () => {
    expect(paymentConfig(null, "1", "http://localhost:3000")).toEqual({ enabled: true, server: "http://localhost:3000", variant: null });
    expect(paymentConfig(null, "1", "http://127.0.0.1:3000/")).toEqual({ enabled: true, server: "http://127.0.0.1:3000", variant: null });
    for (const d of [undefined, "", "https://courtbook-three.vercel.app", "http://evil.example", "http://localhost:3000/api", "http://u:p@localhost:3000", "http://localhost.evil.example", "javascript:alert(1)"])
      expect(paymentConfig(null, "1", d)).toEqual({ enabled: false, reason: "bad-dev-server" });
  });
  it("A1: which club modes the app reserves — unknown and simulated modes stay on the website", () => {
    expect(reservableInApp("at_desk", false)).toBe(true);
    expect(reservableInApp("at_desk", true)).toBe(true);
    expect(reservableInApp("fee_online", true)).toBe(true);
    expect(reservableInApp("fee_online", false)).toBe(false);
    for (const m of ["simulated", "fee_offline", "", null, undefined, "AT_DESK"]) expect(reservableInApp(m, true)).toBe(false);
  });
});

describe("A2: where a reservation goes next", () => {
  it("a pending hold never shows 'Court booked'", () => {
    expect(afterReserve("confirmed")).toBe("booking-new");
    expect(afterReserve("pending")).toBe("pay");
    for (const s of ["expired", "cancelled", "no_show", "weird"]) expect(afterReserve(s)).toBe("booking");
  });
});

describe("the reserve button with fee payments", () => {
  const ready = { phase: "idle" as const, signedIn: true, online: true, blocked: false, modePending: false, atDesk: false, priceKnown: true };
  it("fee_online on: pressable, says it will ask for the fee", () => {
    expect(reserveButton({ ...ready, feeOnline: true })).toEqual({ label: "Reserve and pay fee", disabled: false });
  });
  it("fee_online off (or any other mode): the website, disabled", () => {
    expect(reserveButton({ ...ready, feeOnline: false })).toEqual({ label: "Reserve on the website for now", disabled: true });
  });
  it("a held court waiting for its fee blocks another reservation (hold_slot would end it), at any club and any mode", () => {
    for (const r of [{ ...ready, atDesk: true }, { ...ready, feeOnline: true }])
      expect(reserveButton({ ...r, held: true })).toEqual({ label: HELD_LABEL, disabled: true });
  });
  it("offline still wins over pressable fee_online", () => {
    expect(reserveButton({ ...ready, feeOnline: true, online: false }).disabled).toBe(true);
  });
});

describe("B2/B3: reading the server's answers — a redirect is never proof, unknown is never a result", () => {
  it("start answers", () => {
    expect(readStart(200, { redirect: "https://pay.example/s/1" })).toEqual({ kind: "redirect", url: "https://pay.example/s/1" });
    expect(readStart(200, { redirect: "http://pay.example/s/1" })).toEqual({ kind: "unsafe-page" });      // never opened
    expect(readStart(200, { redirect: "javascript:alert(1)" })).toEqual({ kind: "unsafe-page" });
    // WS1: a host not authorised for this build, or no host configured: not opened, and NOT the end of the attempt
    expect(readStart(200, { redirect: "https://evil.example/s/1" })).toEqual({ kind: "unsafe-page" });
    expect(readStart(200, { redirect: "https://pay.example/s/1" }, [])).toEqual({ kind: "unsafe-page" });
    expect(readStart(200, { redirect: 42 })).toEqual({ kind: "unsafe-page" });
    expect(keepKeyAfterStart({ kind: "unsafe-page" })).toBe(true);
    expect(startProblem({ kind: "unsafe-page" }, true)).toBe(UNSAFE_PAGE);
    expect(UNSAFE_PAGE).not.toMatch(/not charged|nothing was charged|refund/i);
    expect(readStart(200, { attempt: "a", outcome: "confirmed" })).toEqual({ kind: "finished", outcome: "confirmed" });
    expect(readStart(200, { attempt: "a", state: "failed" })).toEqual({ kind: "ended", state: "failed" });
    expect(readStart(409, { error: "hold_expired", final: true })).toEqual({ kind: "refused", error: "hold_expired", final: true });
    expect(readStart(502, { error: "payment_uncertain", final: false })).toEqual({ kind: "refused", error: "payment_uncertain", final: false });
    expect(readStart(401, { error: "not_authenticated" })).toEqual({ kind: "auth" });
    for (const b of [null, "x", [], {}, { error: "<script>" }]) expect(readStart(500, b)).toEqual({ kind: "unknown" });
  });
  it("status answers: only known states; anything else is unknown, never 'paid'", () => {
    expect(readStatus(200, status({ state: "confirmed" }))).toMatchObject({ kind: "status", status: { state: "confirmed" } });
    expect(readStatus(200, { ...status(), state: "paid" })).toEqual({ kind: "unknown" });
    expect(readStatus(200, { ...status(), state: undefined })).toEqual({ kind: "unknown" });
    expect(readStatus(404, { error: "not_found", final: true })).toEqual({ kind: "refused", error: "not_found" });
    // the server could not read the records (review of PR #37): unknown, never a refusal or a state
    expect(readStatus(503, { error: "payment_status_unavailable", final: false })).toEqual({ kind: "unknown" });
    expect(readStatus(401, {})).toEqual({ kind: "auth" });
    expect(readStatus(200, { ...status(), attemptsLeft: 99 })).toMatchObject({ status: { attemptsLeft: 3 } });
  });
  it("only https payment pages, no credentials in them", () => {
    expect(safePaymentPage("https://pay.example/x?y=1")).toBe(true);
    for (const u of ["http://pay.example", "https://u:p@pay.example", "courtbook://x", "", 3, null, `https://x/${"a".repeat(3000)}`, "https://evil.example/x"]) expect(safePaymentPage(u)).toBe(false);
  });
});

describe("C: the request key (M12.1 rules: same key → same attempt; never two unresolved)", () => {
  it("kept while the attempt may be unresolved, dropped when it has ended", () => {
    expect(keepKeyAfterStart({ kind: "redirect", url: "https://x" })).toBe(true);
    expect(keepKeyAfterStart({ kind: "unknown" })).toBe(true);
    expect(keepKeyAfterStart({ kind: "auth" })).toBe(true);
    expect(keepKeyAfterStart({ kind: "refused", error: "payment_uncertain", final: false })).toBe(true);
    expect(keepKeyAfterStart({ kind: "refused", error: "payment_in_progress", final: false })).toBe(true);
    expect(keepKeyAfterStart({ kind: "refused", error: "gateway_error", final: true })).toBe(false);
    expect(keepKeyAfterStart({ kind: "finished", outcome: "confirmed" })).toBe(false);
    expect(keepKeyAfterStart({ kind: "ended", state: "failed" })).toBe(false);
    expect(keepKeyAfterStatus(status({ state: "payment_open" }))).toBe(true);
    expect(keepKeyAfterStatus(status({ state: "checking" }))).toBe(true);
    for (const s of ["awaiting_payment", "confirmed", "hold_expired", "refund_due", "cancelled"] as const) expect(keepKeyAfterStatus(status({ state: s }))).toBe(false);
  });
});

/** A phone: secure storage that can fail, a server we script, a connection we switch. */
function phone() {
  const store = new Map<string, string>();
  const sent: Array<{ path: string; body: Record<string, string>; token?: string }> = [];
  let answers: Array<{ status: number; body: unknown } | null | (() => Promise<{ status: number; body: unknown } | null>)> = [];
  let n = 0, clock = 0;
  const env = { online: true, storageFails: false, signedIn: "user-a" as string | null };
  const deps: PayDeps = {
    storage: {
      getItem: async (k) => store.get(k) ?? null,
      setItem: async (k, v) => { if (env.storageFails) throw new Error("keystore"); store.set(k, v); },
      removeItem: async (k) => { store.delete(k); },
    },
    post: async (path, body, token) => { sent.push({ path, body, token }); const a = answers.shift(); return typeof a === "function" ? a() : (a ?? null); },
    session: async () => (env.signedIn ? { userId: env.signedIn, token: `jwt-${env.signedIn}` } : null),
    newKey: () => `key-${++n}`,
    isOnline: () => env.online,
    now: () => (clock += 1_000),
  };
  return { store, sent, deps, env, answer: (...a: typeof answers) => { answers = a; } };
}

/** The request key stored on the phone for one payment of one account (undefined: no entry at all). */
function storedKey(store: Map<string, string>, user: string, payment: string): string | null | undefined {
  const raw = store.get(paymentStorageKey(user));
  if (!raw) return undefined;
  const e = (JSON.parse(raw).entries as { paymentId: string; requestKey: string | null }[]).find((x) => x.paymentId === payment);
  return e ? e.requestKey : undefined;
}

describe("C1–C3: recovery on the phone", () => {
  const U = "user-a", B = "booking-1", P = "payment-1";

  it("the key is stored BEFORE the request is sent, and the same key is sent again after a lost answer", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(null);                                                       // answer lost
    expect(await c.start(U, B, P)).toEqual({ kind: "unknown" });
    expect(storedKey(ph.store, U, P)).toBe("key-1");
    ph.answer({ status: 200, body: { redirect: "https://pay.example/s/1" } });
    await c.start(U, B, P);
    expect(ph.sent.map((s) => s.body.requestKey)).toEqual(["key-1", "key-1"]);
  });

  it("the app killed and restarted: a new controller reads the stored key and reuses it", async () => {
    const ph = phone();
    ph.answer(null);
    await new PayController(ph.deps).start(U, B, P);
    const after = new PayController(ph.deps);                              // a new process
    expect((await after.toRecover(U))?.bookingId).toBe(B);
    ph.answer({ status: 200, body: { redirect: "https://pay.example/s/1" } });
    await after.start(U, B, P);
    expect(ph.sent.map((s) => s.body.requestKey)).toEqual(["key-1", "key-1"]);
  });

  it("a double tap sends one request; the second tap is ignored while the first is in flight", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    let release!: () => void;
    ph.answer(() => new Promise((ok) => { release = () => ok({ status: 200, body: { redirect: "https://pay.example/s/1" } }); }));
    const first = c.start(U, B, P);
    await new Promise((r) => setTimeout(r, 0));
    expect(await c.start(U, B, P)).toEqual({ kind: "busy" });
    expect(await c.check(U, P)).toEqual({ kind: "busy" });
    release();
    expect(await first).toEqual({ kind: "redirect", url: "https://pay.example/s/1" });
    expect(ph.sent).toHaveLength(1);
  });

  it("offline: nothing is sent and nothing is stored", async () => {
    const ph = phone();
    ph.env.online = false;
    const c = new PayController(ph.deps);
    expect(await c.start(U, B, P)).toEqual({ kind: "offline" });
    expect(await c.check(U, P)).toEqual({ kind: "offline" });
    expect(ph.sent).toEqual([]);
  });

  it("if the key cannot be stored, nothing is sent", async () => {
    const ph = phone();
    ph.env.storageFails = true;
    expect(await new PayController(ph.deps).start(U, B, P)).toEqual({ kind: "not-saved" });
    expect(ph.sent).toEqual([]);
  });

  it("nothing is ever retried on its own: an unknown outcome, then only reads until the player taps Pay", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer({ status: 502, body: { error: "payment_uncertain", final: false } },
      { status: 200, body: status({ state: "checking" }) }, { status: 200, body: status({ state: "checking" }) });
    await c.start(U, B, P);
    await c.check(U, P);
    await c.check(U, P);
    expect(ph.sent.map((s) => s.path)).toEqual(["/api/native/pay/start", "/api/native/pay/status", "/api/native/pay/status"]);
    expect(storedKey(ph.store, U, P)).toBe("key-1");   // kept: the attempt is unresolved
  });

  it("a failed attempt drops the key, so the next tap is a new attempt (if tries remain)", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer({ status: 200, body: { redirect: "https://pay.example/s/1" } }, { status: 200, body: status({ state: "awaiting_payment", attemptsLeft: 2, attempt: { status: "failed", outcome: null, attemptNo: 1 } }) },
      { status: 200, body: { redirect: "https://pay.example/s/2" } });
    await c.start(U, B, P);
    await c.check(U, P);
    await c.start(U, B, P);
    expect(ph.sent.filter((s) => s.path.endsWith("start")).map((s) => s.body.requestKey)).toEqual(["key-1", "key-2"]);
  });

  it("a final refusal drops the key; a final state forgets the payment", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer({ status: 409, body: { error: "hold_expired", final: true } }, { status: 200, body: status({ state: "hold_expired" }) });
    await c.start(U, B, P);
    expect(storedKey(ph.store, U, P)).toBeNull();
    await c.check(U, P);
    expect(ph.store.has(paymentStorageKey(U))).toBe(false);
  });

  it("an account switch: the other account sees nothing of it, and its own payment is separate", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(null);
    await c.start(U, B, P);
    expect(await c.entries("user-b")).toEqual([]);
    ph.answer(null);
    await c.start("user-b", "booking-2", "payment-2");
    expect(storedKey(ph.store, "user-b", "payment-2")).toBe("key-2");
    expect(storedKey(ph.store, U, P)).toBe("key-1");
    // a stored record naming another user (tampered or copied) is not believed
    ph.store.set(paymentStorageKey("user-c"), ph.store.get(paymentStorageKey(U))!);
    expect(await c.entries("user-c")).toEqual([]);
  });

  it("no token, key or payment id ever goes into a URL", async () => {
    const ph = phone();
    ph.answer(null, null);
    const c = new PayController(ph.deps);
    await c.start(U, B, P);
    await c.check(U, P);
    expect(ph.sent.map((s) => s.path)).toEqual(["/api/native/pay/start", "/api/native/pay/status"]);
  });
});

describe("C (review of PR #37): another booking's payment never replaces an unresolved one", () => {
  const U = "user-a";
  const redirect = (n: number) => ({ status: 200, body: { redirect: `https://pay.example/s/${n}` } });
  const st = (state: string) => ({ status: 200, body: status({ state: state as PaymentStatus["state"] }) });
  const starts = (ph: ReturnType<typeof phone>) => ph.sent.filter((s) => s.path.endsWith("/start")).map((s) => `${s.body.paymentId}:${s.body.requestKey}`);

  it("screen switching: opening (and paying) another booking keeps the first payment's unresolved key; going back reuses it", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    await c.remember(U, "b1", "p1");
    ph.answer(null);                                                       // p1: answer lost — outcome unknown
    await c.start(U, "b1", "p1");
    await c.remember(U, "b2", "p2");                                       // the player opens another booking's screen
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");
    expect(storedKey(ph.store, U, "p2")).toBeNull();
    ph.answer(redirect(2));
    await c.start(U, "b2", "p2");
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");
    ph.answer(redirect(1));
    await c.start(U, "b1", "p1");                                          // back to the first: the SAME attempt
    expect(starts(ph)).toEqual(["p1:key-1", "p2:key-2", "p1:key-1"]);
  });

  it("reopening the app after visiting another booking: both are remembered, and the unresolved one is recovered first", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(redirect(1));
    await c.start(U, "b1", "p1");                                          // p1's page is open
    await c.remember(U, "b2", "p2");                                       // p2 opened later, never paid
    const reopened = new PayController(ph.deps);                           // the app is killed and reopened
    expect((await reopened.entries(U)).map((e) => e.paymentId).sort()).toEqual(["p1", "p2"]);
    expect((await reopened.toRecover(U))?.bookingId).toBe("b1");          // the payment-return link opens p1, not the newer p2
  });

  it("returning from p1's payment page after visiting p2: p1's answer changes only p1", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(redirect(1));
    await c.start(U, "b1", "p1");
    await c.remember(U, "b2", "p2");
    ph.answer(st("confirmed"));
    await c.check(U, "p1");
    expect(storedKey(ph.store, U, "p1")).toBeUndefined();                  // ended at the server: tidied away
    expect(storedKey(ph.store, U, "p2")).toBeNull();                        // untouched
  });

  it("other payments are removed only after the server says they ended — reads only, and an unknown answer keeps them", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(null, redirect(3));
    await c.start(U, "b1", "p1");                                          // unknown
    await c.start(U, "b3", "p3");                                          // page open
    await c.remember(U, "b2", "p2");
    ph.sent.length = 0;
    ph.answer(null, st("payment_open"));                                  // p1: no answer; p3: still open
    await c.settleOthers(U, "p2");
    expect(ph.sent.every((s) => s.path.endsWith("/status"))).toBe(true);
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");
    expect(storedKey(ph.store, U, "p3")).toBe("key-2");
    ph.answer({ status: 503, body: { error: "payment_status_unavailable", final: false } }, st("hold_expired"));
    await c.settleOthers(U, "p2");
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");                    // a temporary server error establishes nothing
    expect(storedKey(ph.store, U, "p3")).toBeUndefined();                  // ended: removed
    expect(storedKey(ph.store, U, "p2")).toBeNull();
  });

  it("two screens writing at once never lose an entry", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(null);
    await Promise.all([c.start(U, "b1", "p1"), c.remember(U, "b2", "p2"), c.remember(U, "b3", "p3"), c.remember(U, "b2", "p2")]);
    expect((await c.entries(U)).map((e) => e.paymentId).sort()).toEqual(["p1", "p2", "p3"]);
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");
  });

  it("releasing one hold forgets only that payment", async () => {
    const ph = phone();
    const c = new PayController(ph.deps);
    ph.answer(null);
    await c.start(U, "b1", "p1");
    await c.remember(U, "b2", "p2");
    await c.forget(U, "p2");
    expect(storedKey(ph.store, U, "p1")).toBe("key-1");
    expect(storedKey(ph.store, U, "p2")).toBeUndefined();
  });
});

describe("B1: what the payment screen says", () => {
  const o = { holdLeftMs: 300_000, online: true, busy: false };
  it("awaiting payment: Pay, Check, Release, countdown", () => {
    expect(payView(status(), o)).toMatchObject({ primary: "pay", primaryLabel: "Pay booking fee", canCheck: true, canAbandon: true, countdown: true });
  });
  it("a page is open or the outcome unknown: never Pay again, never Release", () => {
    for (const s of ["payment_open", "checking"] as const) {
      const v = payView(status({ state: s }), o);
      expect(v.primary).not.toBe("pay");
      expect(v.canAbandon).toBe(false);
    }
    expect(payView(status({ state: "payment_open" }), o).primary).toBe("continue");
    expect(payView(status({ state: "checking" }), o).primary).toBe("check");
  });
  it("hold time up on the phone's clock: Check, not Pay (the server decides)", () => {
    expect(payView(status(), { ...o, holdLeftMs: 0 }).primary).toBe("check");
  });
  it("three attempts used: no Pay", () => {
    expect(payView(status({ attemptsLeft: 0 }), o).primary).toBe("check");
  });
  it("confirmed → booking; expired, refund due: explained, nothing to press but the booking", () => {
    expect(payView(status({ state: "confirmed" }), o)).toMatchObject({ title: "Court booked", primary: "view-booking" });
    // 0109 (M1): "No fee was taken" only when the server says every attempt took nothing
    expect(payView(status({ state: "hold_expired", noFeeTaken: true }), o).message).toMatch(/No fee was taken/);
    expect(payView(status({ state: "hold_expired", noFeeTaken: false }), o).message).toBe(HOLD_ENDED_UNCERTAIN);
    expect(payView(status({ state: "hold_expired", noFeeTaken: false }), o).message).not.toMatch(/No fee was taken/);
    expect(payView(status({ state: "refund_due" }), o).message).toMatch(/refunded/);
    expect(payView(null, o).title).toMatch(/Checking/);
  });
  it("§2 (P-13, local database): refund due on a CANCELLED booking says it was cancelled, not that the payment came late", () => {
    const v = payView(status({ state: "refund_due", bookingStatus: "cancelled" }), o);
    expect(v.title).toBe("Booking cancelled, refund due");
    expect(v.message).toBe(REFUND_DUE_CANCELLED);
    expect(v.message).not.toMatch(/arrived after/);
    expect(payView(status({ state: "refund_due", bookingStatus: "expired" }), o).message).toMatch(/arrived after/);   // a late payment still says so
  });
  it("§2 (P-14, local database): a refund that was recorded says 'refunded', never 'if you were charged… will be refunded'", () => {
    for (const st of ["hold_expired", "cancelled"] as const) {
      const v = payView(status({ state: st, paymentStatus: "refunded" }), o);
      expect(v.message).toBe(FEE_REFUNDED);
      expect(`${v.title} ${v.message}`).not.toMatch(/will be refunded|refund due/i);
    }
    expect(payView(status({ state: "cancelled", paymentStatus: "paid" }), o).message).toBeNull();   // unchanged otherwise
  });
  it("'Court booked' only for confirmed", () => {
    for (const s of ["awaiting_payment", "payment_open", "checking", "hold_expired", "refund_due", "cancelled"] as const)
      expect(payView(status({ state: s }), o).title).not.toMatch(/booked/i);
  });
  it("the cancellation wording is exactly the approved sentence", () => {
    expect(FEE_TERMS).toBe("The MatchSlot booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed.");
  });
  it("an unknown start outcome tells the player not to pay again, and says nothing will be retried", () => {
    expect(startProblem({ kind: "refused", error: "payment_uncertain", final: false }, true)).toMatch(/Don't pay again/);
    expect(startProblem({ kind: "unknown" }, true)).toMatch(/Nothing will be tried again on its own/);
    expect(startProblem({ kind: "unknown" }, false)).toMatch(/offline/);
  });
});

describe("D: the fee on the booking screen", () => {
  it("each payment status in words; unknown is never 'paid'", () => {
    expect(feeLine("paid", 1)).toEqual({ value: "$1.00 paid", note: "Paid online" });
    expect(feeLine("pending", 1).note).toBe("Awaiting payment");
    expect(feeLine("refund_due", 1).note).toBe("Refund due");
    expect(feeLine("refunded", 1).note).toBe("Refunded");
    // review of bfdb39d: never "Not paid" — "Not confirmed" without the server's evidence, "Not charged" only with it
    for (const st of ["expired", "failed"]) {
      expect(feeLine(st, 1)).toEqual({ value: "Not confirmed", note: "If you were charged, the fee will be refunded." });
      expect(feeLine(st, 1, true)).toEqual({ value: "Not charged", note: "No fee was taken" });
      for (const notEvidence of [undefined, false, 1, "true"] as unknown[]) expect(feeLine(st, 1, notEvidence as boolean).value).not.toMatch(/charged|paid/i);
    }
    expect(feeLine("pending", 1).value).toBe("$1.00 not confirmed yet");
    for (const s of [undefined, null, "", "weird", "PAID"]) expect(feeLine(s, 1).value).not.toMatch(/paid$/i);
  });
  it("cancelling: the player's own cancellation keeps the fee; a $0 fee has nothing to say; no refund maths", () => {
    expect(feeCancelNote("paid", 1)).toBe("The $1.00 booking fee is not refunded when you cancel. It is refunded if the club cancels.");
    expect(feeCancelNote("paid", 0)).toBe("There was no booking fee.");
    expect(feeCancelNote(undefined, 1)).toBe(FEE_TERMS);
  });
});

describe("B2/G: the app carries no server or provider credential and no payment-provider logic", () => {
  const fs = nodeRequire("fs"), path = nodeRequire("path");
  const root = path.join(__dirname, "..");
  const files: string[] = [];
  (function walk(d: string) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) { if (["app", "lib", "components", "shared"].includes(path.relative(root, p).split(path.sep)[0])) walk(p); }
      else if (/\.(ts|tsx|js|json)$/.test(f)) files.push(p);
    }
  })(root);
  const src = files.filter((f) => !f.includes(`${path.sep}node_modules${path.sep}`)).map((f) => [f, fs.readFileSync(f, "utf8")] as const);

  it("no service-role key, cron secret or provider credential is referenced by app code", () => {
    expect(src.length).toBeGreaterThan(50);
    for (const [f, t] of src) expect([f, /SERVICE_ROLE|service_role|CRON_SECRET|WHISH_|PAYMENT_PROVIDER|sk_live|secret_key/i.test(t)]).toEqual([f, false]);
  });
  it("the app never calls a provider or the server-only payment functions itself", () => {
    for (const [f, t] of src) {
      expect([f, /rpc\(\s*["'](record_attempt_result|open_payment_attempt|abandon_payment_attempt|start_payment_attempt|confirm_payment|reconcile_provider_charge|complete_fee_refund)/.test(t)]).toEqual([f, false]);
      expect([f, /whish\.money|api\.whish|areeba/i.test(t)]).toEqual([f, false]);
    }
  });
  it("app.json / app.config: no new permission for payments", () => {
    const cfg = fs.readFileSync(path.join(root, "app.config.ts"), "utf8");
    expect(cfg).not.toMatch(/web-browser|payment/i);
  });
});

describe("0109 (M12 review M1/M2)", () => {
  it("the server's noFeeTaken is read strictly: anything but true is not 'no fee was taken'", () => {
    const base = { state: "hold_expired", bookingStatus: "expired", paymentStatus: "expired", holdExpiresAt: null, attempt: null, attemptsLeft: 2, refundsDue: 0 };
    for (const [v, want] of [[true, true], [false, false], ["true", false], [undefined, false], [1, false]] as const) {
      const r = readStatus(200, { ...base, noFeeTaken: v });
      expect(r.kind === "status" && r.status.noFeeTaken).toBe(want);
    }
  });
  it("the booking screen's fee line never says 'No fee was taken' unless told so", () => {
    expect(feeLine("expired", 1).note).toBe(NOT_CONFIRMED_NOTE);
    expect(NOT_CONFIRMED_NOTE).toBe(SHARED_NOT_CONFIRMED);
    expect(feeLine("failed", 1).note).not.toMatch(/No fee/);
    expect(feeLine("expired", 1, true).note).toBe("No fee was taken");
  });
  it("release_hold's answer: already_confirmed is never treated as released; an old server's empty answer is", () => {
    expect(releaseOutcome("already_confirmed")).toBe("already_confirmed");
    expect(releaseOutcome("already_closed")).toBe("already_closed");
    expect(releaseOutcome("released")).toBe("released");
    expect(releaseOutcome(null)).toBe("released");
    expect(releaseOutcome("")).toBe("released");
  });
});

describe("0109 (M12 review S3): an attempt that ended", () => {
  it("expired (possibly CourtBook's own timeout) never says nothing was charged; failed (the provider refused) does", () => {
    expect(startProblem({ kind: "ended", state: "expired" }, true)).toBe("That payment page expired. If you were charged, the fee is recorded as owed to you and MatchSlot refunds it.");
    expect(startProblem({ kind: "ended", state: "expired" }, true)).not.toMatch(/Nothing was charged/);
    expect(startProblem({ kind: "ended", state: "failed" }, true)).toMatch(/Nothing was charged/);
  });
});

describe("payment-account binding (review 3 Dec): every request carries the initiating account's token, or is not sent", () => {
  const U = "user-a", B = "booking-1", P = "payment-1";
  const open = { status: 200, body: { url: "https://pay.example/x", attempt: "a1" } };

  it("start and status go with user-a's own token", async () => {
    const ph = phone();
    ph.answer(open, { status: 200, body: { state: "payment_open" } });
    const c = new PayController(ph.deps);
    await c.start(U, B, P);
    await c.check(U, P);
    expect(ph.sent.map((x) => x.token)).toEqual(["jwt-user-a", "jwt-user-a"]);
  });
  it("another account signed in when the start would leave: nothing is sent, the key stays for user-a", async () => {
    const ph = phone();
    ph.env.signedIn = "user-b";
    const c = new PayController(ph.deps);
    expect(await c.start(U, B, P)).toEqual({ kind: "account-changed" });
    expect(ph.sent).toEqual([]);
    expect(storedKey(ph.store, U, P)).toBe("key-1");               // kept: the same attempt if user-a taps again
  });
  it("signed out: nothing is sent either", async () => {
    const ph = phone();
    ph.env.signedIn = null;
    expect(await new PayController(ph.deps).start(U, B, P)).toEqual({ kind: "account-changed" });
    expect(ph.sent).toEqual([]);
  });
  it("a status read (or recovery) for user-a while user-b is signed in asks nothing and leaves user-a's entries", async () => {
    const ph = phone();
    ph.answer(open);
    const c = new PayController(ph.deps);
    await c.start(U, B, P);
    ph.env.signedIn = "user-b";
    expect(await c.check(U, P)).toEqual({ kind: "account-changed" });
    await c.settleOthers(U, "other");
    expect(ph.sent.length).toBe(1);
    expect(storedKey(ph.store, U, P)).toBe("key-1");
  });
});

describe("payment wording (review 3 Dec, round 4): claims only what the server's evidence supports", () => {
  it("an unexpected or unknown refusal never says nothing was charged", () => {
    for (const error of ["something_new", "bad_request", "gateway_error", "internal"]) {
      const m = startProblem({ kind: "refused", error, final: true }, true)!;
      expect([error, m]).toEqual([error, expect.not.stringMatching(/nothing was charged/i)]);
      expect(m).toMatch(/Check payment/);
    }
    expect(startProblem({ kind: "refused", error: "something_new", final: true }, true)).toBe(UNEXPECTED_REFUSAL);
  });
  it("only a refusal where nothing reached a provider may say so", () => {
    expect(startProblem({ kind: "refused", error: "payments_not_configured", final: true }, true)).toMatch(/Nothing was charged/);
  });
  it("an unknown outcome never promises a duplicate charge is impossible; it says what happens if one occurs", () => {
    const v = payView({ state: "checking" } as never, { holdLeftMs: null, online: true, busy: false });
    expect(v.message).toBe(CHECKING_MESSAGE);
    expect(v.message).not.toMatch(/won't be charged twice|cannot be charged twice|never be charged twice/i);
    expect(v.message).toMatch(/owed to you/);   // recorded, not promised as done (overnight 7→8 Dec)
    expect(v.message).toMatch(/Don't pay again/);
  });
  it("no wording anywhere in the payment texts promises that duplicate charges cannot happen", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../lib/feePayment.ts"), "utf8");
    expect(src).not.toMatch(/won't be charged twice|charged twice is impossible|never charged twice/i);
  });
});

describe("WS1 (7 Dec): never a second attempt while an earlier attempt of the same payment is unknown", () => {
  const { payView: view, EARLIER_ATTEMPT_UNKNOWN: words } = jest.requireActual("../lib/feePayment") as typeof import("../lib/feePayment");
  const base = { state: "awaiting_payment", bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: null, attemptsLeft: 2, refundsDue: 0 } as const;
  it("CourtBook timed out attempt 1 (not 'no fee taken') with the hold still waiting: Check payment, no Pay", () => {
    const v = view({ ...base, attempt: { status: "expired", outcome: null, attemptNo: 1 }, noFeeTaken: false } as never, { holdLeftMs: 300_000, online: true, busy: false });
    expect(v).toMatchObject({ title: "Checking your earlier payment", primary: "check", message: words });
    expect(v.message).not.toMatch(/automatic/i);
  });
  it("the provider itself said attempt 1 failed (no fee taken): Pay is offered again", () => {
    const v = view({ ...base, attempt: { status: "failed", outcome: null, attemptNo: 1 }, noFeeTaken: true } as never, { holdLeftMs: 300_000, online: true, busy: false });
    expect(v).toMatchObject({ primary: "pay" });
  });
});

describe("P0-A (overnight 7→8 Dec, Main's 0132 #357): a timed-out attempt reads 'checking'; the hold's end is said too", () => {
  const opts = (holdLeftMs: number | null) => ({ holdLeftMs, online: true, busy: false });
  it("hold live: 'Checking your payment', Check only, never Pay", () => {
    const v = payView(status({ state: "checking", bookingStatus: "pending" }), opts(300_000));
    expect([v.title, v.primary]).toEqual(["Checking your payment", "check"]);
  });
  it("the server says the booking expired: the court was released AND the payment is unknown; Check stays", () => {
    const v = payView(status({ state: "checking", bookingStatus: "expired", noFeeTaken: false }), opts(null));
    expect([v.title, v.primary]).toEqual(["Hold ended, payment not confirmed yet", "check"]);
    expect(v.message).toMatch(/court was released/);
    expect(v.message).not.toMatch(/automatic/i);
  });
  it("the hold time has passed though the booking still reads pending (before the sweep): the same", () => {
    expect(payView(status({ state: "checking", bookingStatus: "pending" }), opts(0)).title).toBe("Hold ended, payment not confirmed yet");
  });
  it("no wording promises a refund as done or automatic", () => {
    expect(CHECKING_MESSAGE).not.toMatch(/will be refunded|automatic/i);
  });
});

describe("R7 (overnight 7→8 Dec): a contradictory status never offers Pay", () => {
  it("'awaiting_payment' while the latest attempt SUCCEEDED (a racing read on the website) → Check, never Pay", () => {
    const v = payView(status({ state: "awaiting_payment", attempt: { status: "succeeded", outcome: "confirmed", attemptNo: 1 } as never, noFeeTaken: false }), { holdLeftMs: 300_000, online: true, busy: false });
    expect([v.title, v.primary]).toEqual(["Checking your payment", "check"]);
  });
});
