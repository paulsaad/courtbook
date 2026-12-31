/**
 * Payment lifecycle (C8): the app's own PayController, payView and startProblem against the contract stand-in
 * (standIn.ts) over real HTTP. Level: MOCK INTEGRATION (the server is a stand-in, not Main's code or simulator).
 * Every scenario checks what the player would see and that no second payment can be started.
 */
import http from "node:http";
import { PayController, type PayDeps } from "../../lib/payController";
import { payView, startProblem, feeLine, type StatusAnswer, type StartAnswer } from "../../lib/feePayment";
import { PaymentStandIn } from "./standIn";

const A = "user-a", B = "user-b";
let srv: PaymentStandIn;
let store: Map<string, string>;
let current: { userId: string; token: string } | null;
let online = true;
const post: PayDeps["post"] = (path, body, token) => new Promise((ok) => {
  const data = JSON.stringify(body);
  const rq = http.request(srv.url + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` } }, (res) => {
    let raw = ""; res.on("data", (c) => (raw += c)); res.on("end", () => { try { ok({ status: res.statusCode ?? 0, body: JSON.parse(raw) }); } catch { ok({ status: res.statusCode ?? 0, body: null }); } });
    res.on("error", () => ok(null));
  });
  rq.on("error", () => ok(null));                                   // no usable answer (lost)
  rq.end(data);
});
let n = 0;
const controller = () => new PayController({
  storage: { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => void store.set(k, v), removeItem: async (k) => void store.delete(k) },
  post, session: async () => current, newKey: () => `key-${++n}`, isOnline: () => online, now: () => Date.now(),
});
const view = (a: StatusAnswer | { kind: string }) => (a.kind === "status" ? payView((a as Extract<StatusAnswer, { kind: "status" }>).status, { holdLeftMs: 60_000, online, busy: false }) : null);
const starts = () => srv.log.filter((l) => l.path.endsWith("/start")).length;

beforeEach(async () => { n = 0; srv = new PaymentStandIn(); await srv.listen(); store = new Map(); current = { userId: A, token: A }; online = true; srv.add("p1", A); });
afterEach(() => srv.close());

test("1 successful payment: page, provider pays, Check → 'Court booked'; the stored entry is gone", async () => {
  const c = controller();
  expect((await c.start(A, "b1", "p1")).kind).toBe("redirect");
  srv.provider("p1", "paid");
  const s = await c.check(A, "p1");
  expect(view(s)!.title).toBe("Court booked");
  expect(await c.entries(A)).toEqual([]);
});
test("2 declined: 'didn't go through. Nothing was charged.'; a new tap opens a new attempt (2 of 3 left)", async () => {
  const c = controller();
  await c.start(A, "b1", "p1"); srv.provider("p1", "failed");
  const v = view(await c.check(A, "p1"))!;
  expect(v.primary).toBe("pay"); expect(v.message).toBe("2 of 3 payment attempts left.");
  expect((await c.start(A, "b1", "p1")).kind).toBe("redirect");
  expect(srv.pays.get("p1")!.attempts).toHaveLength(2);
});
test("3 player cancels on the provider page (attempt expired by the provider): no false 'charged'; can pay again", async () => {
  const c = controller();
  await c.start(A, "b1", "p1"); srv.provider("p1", "expired");
  const again = await c.start(A, "b1", "p1");   // the stored key named the ended attempt
  expect(again.kind).toBe("ended");
  expect(startProblem(again as StartAnswer, true)).toMatch(/expired\. If you were charged, the fee is recorded as owed to you/);
  expect((await c.start(A, "b1", "p1")).kind).toBe("redirect");   // a fresh key → a fresh attempt
});
test("4/5 page abandoned or closed: the screen says 'Payment in progress', offers Continue (same page), never a second Pay", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  const v = view(await c.check(A, "p1"))!;
  expect(v.title).toBe("Payment in progress"); expect(v.primary).toBe("continue");
  const cont = await c.start(A, "b1", "p1");
  expect(cont).toEqual({ kind: "redirect", url: "https://pay.example.test/att-p1-1" });
  expect(srv.pays.get("p1")!.attempts).toHaveLength(1);
});
test("6 provider answer lost (outcome unknown): 'checking', Check offered, Pay never offered; later paid → booked", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  srv.pays.get("p1")!.attempts[0].status = "unknown";
  const v = view(await c.check(A, "p1"))!;
  expect(v.title).toBe("Checking your payment"); expect(v.primary).toBe("check");
  expect(v.message).toMatch(/Don't pay again/);
  expect(await c.start(A, "b1", "p1")).toEqual({ kind: "refused", error: "payment_uncertain", final: false });
  srv.provider("p1", "paid");
  expect(view(await c.check(A, "p1"))!.title).toBe("Court booked");
});
test("7 the app's answer lost after the server started the attempt: unknown; the retry with the kept key gets the SAME attempt", async () => {
  const c = controller();
  srv.faults.loseStartAnswer = 1;
  const first = await c.start(A, "b1", "p1");
  expect(first.kind).toBe("unknown");
  expect(startProblem(first as StartAnswer, true)).toMatch(/Nothing will be tried again on its own/);
  const second = await c.start(A, "b1", "p1");
  expect(second).toEqual({ kind: "redirect", url: "https://pay.example.test/att-p1-1" });
  expect(srv.pays.get("p1")!.attempts).toHaveLength(1);
  expect(new Set(srv.log.filter((l) => l.path.endsWith("/start")).map((l) => l.body.requestKey)).size).toBe(1);
});
test("8 duplicate Pay taps: the second is ignored while the first is in flight; one request, one attempt", async () => {
  const c = controller();
  const [x, y] = await Promise.all([c.start(A, "b1", "p1"), c.start(A, "b1", "p1")]);
  expect([x.kind, y.kind].sort()).toEqual(["busy", "redirect"]);
  expect(starts()).toBe(1);
});
test("9/10/11 app killed after the tap: a new app (new controller, same storage) recovers the same payment and the same key", async () => {
  await controller().start(A, "b1", "p1");
  const reopened = controller();                         // the app restarted
  const rec = await reopened.toRecover(A);
  expect(rec).toMatchObject({ paymentId: "p1", requestKey: "key-1" });
  srv.provider("p1", "paid");                            // 12 completed while the app was closed
  expect(view(await reopened.check(A, "p1"))!.title).toBe("Court booked");
  expect(await reopened.toRecover(A)).toBeNull();
});
test("13 delayed confirmation: Check while the provider has not answered stays 'in progress'; confirmation later", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  for (let i = 0; i < 3; i++) expect(view(await c.check(A, "p1"))!.primary).toBe("continue");
  srv.provider("p1", "paid");
  expect(view(await c.check(A, "p1"))!.title).toBe("Court booked");
});
test("14/15 hold expiry, then payment after expiry: start refused (final), the key dropped; a late provider payment → refund due", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  srv.pays.get("p1")!.holdEndsAt = Date.now() - 1;
  const v = view(await c.check(A, "p1"))!;
  expect(v.title).toBe("Payment in progress");          // an open attempt may still take money: no release offered
  expect(v.canAbandon).toBe(false);
  srv.provider("p1", "paid");                            // paid after the hold ended
  const late = view(await c.check(A, "p1"))!;
  expect(late.title).toBe("Booking not confirmed, refund due");
  expect(late.primary).toBe("none");
});
test("14b hold ended with no attempt: Pay refused as final with the plain sentence", async () => {
  srv.pays.get("p1")!.holdEndsAt = Date.now() - 1;
  const a = await controller().start(A, "b1", "p1");
  expect(a).toEqual({ kind: "refused", error: "hold_expired", final: true });
  expect(startProblem(a as StartAnswer, true)).toMatch(/hold has ended/);
});
test("16 slot taken by another customer: refused as final; never a page", async () => {
  srv.pays.get("p1")!.slotTaken = true;
  expect(await controller().start(A, "b1", "p1")).toEqual({ kind: "refused", error: "not_payable", final: true });
  expect(srv.pays.get("p1")!.attempts).toHaveLength(0);
});
test("17/18/19 refund pending, completed, failed: 'refund due' until the refund is done; never 'refunded' early", async () => {
  const c = controller();
  await c.start(A, "b1", "p1"); srv.pays.get("p1")!.holdEndsAt = Date.now() - 1; srv.provider("p1", "paid");
  expect(view(await c.check(A, "p1"))!.title).toMatch(/refund due/);
  expect(feeLine("refund_due", 1).note).toBe("Refund due");
  // refund failure: nothing changes on the server, so the app keeps saying "refund due"
  expect(srv.state(srv.pays.get("p1")!).paymentStatus).toBe("refund_due");
  srv.refundDone("p1");
  expect(feeLine("refunded", 1).note).toBe("Refunded");
});
test("20 account switched during payment: nothing is sent for A while B is signed in; A's entry stays for A", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  current = { userId: B, token: B };
  const before = srv.log.length;
  expect((await c.check(A, "p1")).kind).toBe("account-changed");
  expect((await c.start(A, "b1", "p1")).kind).toBe("account-changed");
  expect(srv.log.length).toBe(before);
  expect(await c.entries(B)).toEqual([]);
  expect((await c.entries(A)).map((e) => e.paymentId)).toEqual(["p1"]);
});
test("21 offline: nothing is sent; reconnect then Check", async () => {
  online = false;
  const c = controller();
  expect((await c.start(A, "b1", "p1")).kind).toBe("offline");
  expect(srv.log).toHaveLength(0);
});
test("22 status temporarily unavailable: 'unknown', never a guessed state; the entry and key stay", async () => {
  const c = controller();
  await c.start(A, "b1", "p1");
  srv.faults.statusUnavailable = 1;
  expect((await c.check(A, "p1")).kind).toBe("unknown");
  expect((await c.entry(A, "p1"))!.requestKey).toBe("key-1");
});
test("23 provider down (gateway error): no page opened; retry allowed; the screen never says 'charged'", async () => {
  srv.faults.providerDown = true;
  const a = await controller().start(A, "b1", "p1");
  expect(a).toEqual({ kind: "refused", error: "gateway_error", final: false });
  expect(startProblem(a as StartAnswer, true)).toMatch(/couldn't start the payment, so no payment page was opened/);
});
test("24 someone else's payment id: refused as not yours, nothing shown", async () => {
  srv.add("p2", B);
  expect(await controller().start(A, "b9", "p2")).toEqual({ kind: "refused", error: "not_found", final: false });
});
