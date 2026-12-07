/**
 * A stand-in for the website's native payment routes (/api/native/pay/start and /status), speaking the documented
 * contract (docs/m12/m12-4-native-payments.md; lib/feePayment.ts readers) over REAL HTTP on 127.0.0.1. It is NOT the
 * server and NOT Main's simulator: it lets the app's own payment code (PayController, payView, startProblem) be driven
 * through every lifecycle scenario with the server's rules modelled explicitly:
 *   - one attempt per request key (same key → same attempt, never a second charge);
 *   - at most 3 attempts per hold; a hold ends at its deadline;
 *   - the provider's outcome arrives later (webhook), can be lost, or can arrive after the hold ended (refund due);
 *   - only the account the payment belongs to gets answers.
 * When Main's local simulator exists, the same scenarios run against it (e2e/payments/README.md).
 */
import http from "node:http";

export type Attempt = { id: string; key: string; status: "open" | "paid" | "failed" | "expired" | "unknown"; no: number };
export type Pay = { id: string; owner: string; bookingStatus: string; holdEndsAt: number; attempts: Attempt[]; paymentStatus: string; refunded: boolean; slotTaken: boolean };
export type Faults = { loseStartAnswer?: number; loseStatusAnswer?: number; providerDown?: boolean; statusUnavailable?: number };

export class PaymentStandIn {
  pays = new Map<string, Pay>();
  faults: Faults = {};
  log: { path: string; body: Record<string, string>; user: string | null }[] = [];
  private server: http.Server | null = null;
  url = "";
  now = () => Date.now();

  add(id: string, owner: string, holdMs = 10 * 60_000): Pay {
    const p: Pay = { id, owner, bookingStatus: "pending", holdEndsAt: this.now() + holdMs, attempts: [], paymentStatus: "pending", refunded: false, slotTaken: false };
    this.pays.set(id, p); return p;
  }
  /** The provider's webhook for an attempt: paid / failed / expired. A payment after the hold ended becomes refund due. */
  provider(payId: string, outcome: "paid" | "failed" | "expired") {
    const p = this.pays.get(payId)!; const a = p.attempts.find((x) => x.status === "open" || x.status === "unknown");
    if (!a) return;
    a.status = outcome;
    if (outcome !== "paid") return;
    if (this.now() > p.holdEndsAt || p.slotTaken) { p.paymentStatus = "refund_due"; p.bookingStatus = "expired"; }   // as the database: a late payment leaves the hold expired (P-09, e2e/payments-db)
    else { p.paymentStatus = "paid"; p.bookingStatus = "confirmed"; }
  }
  refundDone(payId: string) { const p = this.pays.get(payId)!; if (p.paymentStatus === "refund_due") { p.paymentStatus = "refunded"; p.refunded = true; } }

  state(p: Pay) {
    const open = p.attempts.find((a) => a.status === "open"), unknown = p.attempts.find((a) => a.status === "unknown");
    const last = p.attempts[p.attempts.length - 1] ?? null;
    // the precedence of the website's feePaymentStatus (src/lib/payments/startFlow.ts), copied rule for rule
    const holdLive = p.bookingStatus === "pending" && this.now() <= p.holdEndsAt;
    const state =
      p.bookingStatus === "confirmed" ? "confirmed"
      : p.bookingStatus === "pending" && open ? "payment_open"
      : open || unknown ? "checking"
      : holdLive ? "awaiting_payment"
      : p.paymentStatus === "refund_due" || p.paymentStatus === "refunded" ? "refund_due"
      : p.bookingStatus === "cancelled" ? "cancelled"
      : "hold_expired";
    return { state, bookingStatus: p.bookingStatus, paymentStatus: p.paymentStatus, holdExpiresAt: new Date(p.holdEndsAt).toISOString(),
      attempt: last ? { status: last.status, outcome: null, attemptNo: last.no } : null, attemptsLeft: 3 - p.attempts.length,
      refundsDue: p.paymentStatus === "refund_due" ? 1 : 0, noFeeTaken: !p.attempts.some((a) => a.status === "paid" || a.status === "unknown") };
  }

  private start(p: Pay, key: string): [number, unknown] {
    const same = p.attempts.find((a) => a.key === key);
    if (same) {                                                    // the same key always names the same attempt
      if (same.status === "open") return [200, { redirect: `https://pay.example.test/${same.id}` }];
      if (same.status === "paid") return [200, { attempt: same.id, outcome: "paid" }];
      if (same.status === "unknown") return [409, { error: "payment_uncertain" }];
      return [200, { attempt: same.id, state: same.status }];
    }
    if (p.bookingStatus === "confirmed") return [409, { error: "not_payable", final: true }];
    if (this.now() > p.holdEndsAt) return [409, { error: "hold_expired", final: true }];
    if (p.slotTaken) return [409, { error: "not_payable", final: true }];
    if (p.attempts.some((a) => a.status === "open" || a.status === "unknown")) return [409, { error: "payment_in_progress" }];
    if (p.attempts.length >= 3) return [409, { error: "attempts_exhausted", final: true }];
    if (this.faults.providerDown) return [502, { error: "gateway_error" }];
    const a: Attempt = { id: `att-${p.id}-${p.attempts.length + 1}`, key, status: "open", no: p.attempts.length + 1 };
    p.attempts.push(a);
    return [200, { redirect: `https://pay.example.test/${a.id}` }];
  }

  async listen(): Promise<string> {
    this.server = http.createServer((req, res) => {
      let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
        const body = (() => { try { return JSON.parse(raw); } catch { return {}; } })() as Record<string, string>;
        const user = (req.headers.authorization ?? "").replace(/^Bearer /, "") || null;
        this.log.push({ path: req.url ?? "", body, user });
        const send = (code: number, b: unknown, lose?: keyof Faults) => {
          if (lose && (this.faults[lose] as number | undefined)) { (this.faults[lose] as number)--; req.socket.destroy(); return; }   // the work is done, the answer is lost
          res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(b));
        };
        const p = this.pays.get(body.paymentId);
        if (!user) return send(401, { error: "auth" });
        if (!p || p.owner !== user) return send(404, { error: "not_found" });
        if (req.url === "/api/native/pay/start") { const [c, b] = this.start(p, body.requestKey); return send(c, b, "loseStartAnswer"); }
        if (req.url === "/api/native/pay/status") {
          if (this.faults.statusUnavailable) { this.faults.statusUnavailable--; return send(503, { error: "payment_status_unavailable" }); }
          return send(200, this.state(p), "loseStatusAnswer");
        }
        send(404, {});
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, "127.0.0.1", () => r()));
    this.url = `http://127.0.0.1:${(this.server!.address() as { port: number }).port}`;
    return this.url;
  }
  close() { this.server?.close(); }
}
