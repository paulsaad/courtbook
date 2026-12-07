/**
 * The device states as the APP reads them (REAL local database, the app's own lib code): what a tester will see on the
 * phones after loading. Run by app-check.sh after load.sh (every scenario). Local only; proves the states and the
 * app's reads of them, not a deployed backend.
 */
import { signIn, supabase } from "../journeys/localSupabase";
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
  expect([...perGame.values()].sort()).toEqual([1, 2]);   // the approval game (Bravo, Charlie); the notice game (Bravo, accepted)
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
  expect(rows.some((r) => r.kind === "join_accepted" || r.kind === "booking_cancelled")).toBe(false);
});
