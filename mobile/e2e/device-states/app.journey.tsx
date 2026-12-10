/**
 * The device states as the APP reads them (REAL local database, the app's own lib code): what a tester will see on the
 * phones after loading. Run by app-check.sh after load.sh (every scenario). Local only; proves the states and the
 * app's reads of them, not a deployed backend.
 */
import { jwt, signIn, supabase } from "../journeys/localSupabase";
import { reserveAsShown } from "../journeys/quoted";
import { randomUUID } from "node:crypto";
import { fetchActivity, fetchUnreadCounts, noticeTarget } from "../../lib/activity";
import { paymentBlock } from "../../lib/paymentState";
import { when } from "../journeys/caps";

const DA = "de00000a-0000-4000-8000-0000000000da", DB = "de00000b-0000-4000-8000-0000000000db", DC = "de00000c-0000-4000-8000-0000000000dc";
afterEach(() => signIn(null));
const tokenOf = async (token: string) => {
  const { data, error } = await supabase.from("bookings").select("id, status, player_id").eq("client_token", token);
  if (error) throw error;
  return data as { id: string; status: string; player_id: string }[];
};

test("DS-1 Bravo's Bell: booking confirmation and club cancellation open the booking; the accepted request opens the game", async () => {
  signIn(DB);
  const rows = await fetchActivity();
  const by = (k: string) => rows.filter((r) => r.kind === k);
  expect(by("booking_confirmed").length).toBeGreaterThan(0);
  for (const n of [...by("booking_confirmed"), ...by("booking_cancelled")]) {
    expect(n.booking_id).toBeTruthy();
    expect(noticeTarget(n)).toMatchObject({ pathname: "/booking/[id]", params: { id: n.booking_id } });
  }
  expect(by("booking_cancelled").length).toBe(1);
  const accepted = by("join_accepted");
  expect(accepted).toHaveLength(1);
  expect(noticeTarget(accepted[0])).toMatchObject({ pathname: "/game/[id]" });
  expect((await fetchUnreadCounts()).notices).toBeGreaterThan(0);
});

test("DS-2 Alpha: the club's cancellation in the Bell opens the booking; Bravo's messages are unread in Messages; two join requests wait", async () => {
  signIn(DA);
  const rows = await fetchActivity();
  const cxl = rows.find((r) => r.kind === "booking_cancelled");
  expect(noticeTarget(cxl!)).toMatchObject({ pathname: "/booking/[id]" });
  expect((await fetchUnreadCounts()).messages).toBeGreaterThan(0);
  const perGame = new Map<string, number>();
  for (const r of rows.filter((x) => x.kind === "join_request")) perGame.set(r.match_id!, (perGame.get(r.match_id!) ?? 0) + 1);
  // the approval game (Bravo, Charlie); the notice game (Bravo, accepted); with matchmaking.sql (dfx-080-c8.2 onwards)
  // also the private game (Charlie, accepted, then closed)
  const { data: priv } = await supabase.from("matches").select("id").eq("note", "Device private game");
  expect([...perGame.values()].sort()).toEqual((priv ?? []).length ? [1, 1, 2] : [1, 2]);
});

when("0132")("DS-3 payments: Alpha's hold has no attempt yet; Bravo's is unresolved (the server says so; nothing new may start); Charlie's are refund_due and refunded", async () => {
  signIn(DA);
  expect(await paymentBlock(DA)).toEqual({ kind: "clear" });                 // a hold with no attempt: nothing in progress
  const [hold] = await tokenOf("de00f001-0000-4000-8000-00000000f001");
  expect(hold.status).toBe("pending");
  signIn(DB);
  // the server's answer (0132): CourtBook's timeout is not resolution; the hold has ended, the payment is unresolved
  expect(await paymentBlock(DB)).toMatchObject({ kind: "blocked", state: "unresolved", holdEnded: true });
  expect((await tokenOf("de00f002-0000-4000-8000-00000000f002"))[0].status).toBe("expired");
  signIn(DC);
  const { data } = await supabase.from("payments").select("status, bookings!inner(client_token)").in("bookings.client_token", ["de00f003-0000-4000-8000-00000000f003", "de00f004-0000-4000-8000-00000000f004"]);
  expect((data as { status: string }[]).map((p) => p.status).sort()).toEqual(["refund_due", "refunded"]);
});

test("DS-4 account switching: Charlie sees only Charlie's booking and none of Bravo's or Alpha's notices", async () => {
  signIn(DC);
  const { data } = await supabase.from("bookings").select("player_id").neq("status", "expired");
  expect(new Set((data as { player_id: string }[]).map((b) => b.player_id))).toEqual(new Set([DC]));
  const rows = await fetchActivity();
  expect(rows.some((r) => r.kind === "booking_cancelled")).toBe(false);
  // Charlie's only acceptance is Charlie's own, in the private game (matchmaking.sql); never Bravo's (DS-1)
  const { data: priv } = await supabase.from("matches").select("id").eq("note", "Device private game");
  expect(rows.filter((r) => r.kind === "join_accepted").map((r) => r.match_id)).toEqual(((priv ?? []) as { id: string }[]).map((m) => m.id));
});

when("0132")("DS-5 same-payment (session C-2/C-4/C-5): Charlie's attempt ended by CourtBook's timeout with the hold live: the server blocks a new payment, even on this same payment; a new FEE hold is refused, a pay-at-club booking is not", async () => {
  signIn(DC);
  const [held] = await tokenOf("de00f005-0000-4000-8000-00000000f005");
  expect(held.status).toBe("pending");
  const { data: pay } = await supabase.from("payments").select("id").eq("booking_id", held.id).single();
  // another payment would be refused (rule P) and so would a second attempt on THIS one (rule S): not "clear" either way
  expect(await paymentBlock(DC)).toMatchObject({ kind: "blocked", state: "unresolved", holdEnded: false });
  expect(await paymentBlock(DC, (pay as { id: string }).id)).toMatchObject({ kind: "blocked", state: "unresolved" });
  const at = (court: string, hh: string) => {
    const d = new Date(Date.now() + 2 * 3600_000 + 6 * 86400_000).toISOString().slice(0, 10);
    const s = new Date(`${d}T${hh}:00+02:00`); return { court, s, e: new Date(s.getTime() + 3600_000) };
  };
  const auth = { auth: { token: jwt({ sub: DC, role: "authenticated" }) } };
  // A new FEE hold for Charlie is refused by rule P (proven on the real payment flow: payments-db P-20, P0A-1). It is not
  // re-tried here: the fixture loader names the payment provider for its own session only, so through the local API a
  // fee hold is refused earlier (payments_not_configured), which would prove nothing about rule P.
  const desk = at("de0001c1-0000-4000-8000-0000000000c1", "07");
  expect((await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: "de0000c1-0000-4000-8000-0000000000c1", courtId: desk.court, start: desk.s, end: desk.e }, auth)).kind).toBe("reserved");
});
