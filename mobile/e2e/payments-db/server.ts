/**
 * A stand-in for the website's two app payment routes (src/app/api/native/pay/start/route.ts and status/route.ts),
 * served from this test process on 127.0.0.1 so the app's own HTTP client (lib/payments.ts) reaches it. Everything
 * the routes do is the website's own code: playerFromBearer (the token checked with the local Auth stand-in),
 * startFeePayment / feePaymentStatus, createAdminClient. Only two things are this file's: Next's response object (a
 * plain JSON answer here) and the provider (Main's fake gateway, provider-independent; not Whish).
 * Fault switches model the network between the phone and the website: the answer lost after the website acted, or no
 * connection at all.
 */
import http from "node:http";
import { createAdminClient } from "@/lib/supabase/admin";
import { playerFromBearer } from "@/lib/supabase/bearer";
import { appReturnUrl, isUuid } from "@/lib/payments/urls";
import { fail, feePaymentStatus, startFeePayment } from "@/lib/payments/startFlow";
import { nativePaymentsEnabled } from "@/lib/payments/native";
import { sweepOpenAttempts } from "@/lib/payments/attempts";
import { runPaymentReconciliation } from "@/lib/payments/reconcile";
import { FakeGateway } from "@/lib/payments/testing/fakeGateway";

export const gw = new FakeGateway(() => Date.now(), "whish");
export const ORIGIN = "https://matchslot.test";
type Fault = { path: "start" | "status"; mode: "lose_answer" | "no_connection" };
const faults: Fault[] = [];
/** The next request to `path` meets this network fault (once). */
export const fault = (f: Fault) => faults.push(f);
export const served: { path: string; status: number; body: Record<string, unknown> }[] = [];

async function route(path: string, req: { headers: Record<string, string | string[] | undefined> }, raw: string) {
  const request = { headers: { get: (n: string) => { const v = req.headers[n.toLowerCase()]; return Array.isArray(v) ? v[0] : v ?? null; } } } as unknown as Request;
  let body: Record<string, unknown> | null = null;
  try { body = JSON.parse(raw || "{}"); } catch { body = {}; }
  if (!nativePaymentsEnabled()) return fail("payments_not_configured", 503);
  if (path === "/api/native/pay/start") {
    if (!body || !isUuid(body.paymentId) || !isUuid(body.requestKey)) return fail("bad_request", 400);
    const who = await playerFromBearer(request);
    if (!who) return fail("not_authenticated", 401);
    return startFeePayment(
      { player: who.player, admin: createAdminClient(), provider: gw, origin: ORIGIN, returnUrl: appReturnUrl },
      { paymentId: body.paymentId, requestKey: body.requestKey },
    );
  }
  if (path === "/api/native/pay/status") {
    if (!body || !isUuid(body.paymentId)) return fail("bad_request", 400);
    const who = await playerFromBearer(request);
    if (!who) return fail("not_authenticated", 401);
    return feePaymentStatus({ player: who.player, admin: createAdminClient(), provider: gw, userId: who.userId }, { paymentId: body.paymentId });
  }
  return { status: 404, body: { error: "not_found", final: true } };
}

let server: http.Server | null = null;
export function startServer(): Promise<void> {
  const port = Number(process.env.PAYDB_PORT);
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const path = (req.url ?? "").split("?")[0];
      const which = path.endsWith("/start") ? "start" : "status";
      const i = faults.findIndex((f) => f.path === which);
      const f = i >= 0 ? faults.splice(i, 1)[0] : null;
      if (f?.mode === "no_connection") { req.socket.destroy(); return; }                // nothing reached the website
      let r: { status: number; body: Record<string, unknown> };
      try { r = await route(path, req, raw); } catch (e) {
        // a crash in the website's code is a finding, never silent: logged, and answered as a server error
        console.error(`stand-in website: ${path} threw: ${(e as Error)?.stack ?? e}`);
        r = { status: 500, body: { error: "internal" } };
      }
      served.push({ path, status: r.status, body: r.body });
      if (f?.mode === "lose_answer") { req.socket.destroy(); return; }                  // it acted; the answer is lost
      res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(r.body));
    });
  });
  return new Promise((ok) => server!.listen(port, "127.0.0.1", () => ok()));
}
export const stopServer = () => new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));

/** What the provider's callback, the return page and the scheduled sweep all end in: ask the provider, record it. */
export const sweep = () => sweepOpenAttempts(createAdminClient(), gw, { minAgeSeconds: 0, maxAgeHours: 24, limit: 100 });
/** The scheduled reconciliation run (charge-level, the provider's own list). */
export const reconcile = () => runPaymentReconciliation(createAdminClient(), gw);
export const admin = () => createAdminClient();
