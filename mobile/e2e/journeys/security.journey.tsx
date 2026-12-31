/**
 * Ownership on the REAL local database, as the app reads it (§11, 7 Dec): another player's booking, a game's chat
 * read by someone outside it. Each test has a negative control: on the local stage "control-ownership"
 * (e2e/db/controls/ownership-broken.control.sql: the owner check and the members-only read deliberately removed),
 * these tests must FAIL — so a pass on a real stage means the rule is there, not that the test cannot see.
 */
import { randomUUID } from "node:crypto";
import { screen, waitFor } from "@testing-library/react-native";
import { signIn } from "./localSupabase";
import { F, net, serviceInsert, show, texts } from "./fixtures";
import { device } from "./messagingHelpers";
import Booking from "../../app/booking/[id]";
import Chat from "../../app/chat/[id]";
import { beirutAt } from "../beirut";   // club time, DST-safe (14 Dec, T2)

const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const G = "9e000000-0000-4000-8000-0000000000e1";
const at = (days: number, hh: string) => { return beirutAt(new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10), Number(hh.slice(0, 2)), Number(hh.slice(3, 5))).toISOString(); };

beforeAll(async () => {
  await serviceInsert("matches", [{ id: G, club_id: F.club, sport: "padel", organizer_id: E(1), start_at: at(5, "19:00"), end_at: at(5, "20:30"), players_needed: 2, join_mode: "open", note: "Security chat" }]);
  await serviceInsert("match_players", [{ match_id: G, profile_id: E(2), status: "accepted" }]);
  await serviceInsert("match_messages", [{ id: randomUUID(), match_id: G, profile_id: E(1), body: "SECRET-members-only-line" }]);
});
beforeEach(() => net.online());
afterEach(() => signIn(null));

test("S-1 another player's booking: the database answers nothing and the booking screen shows none of it", async () => {
  const { data, error } = await device(F.A).rpc("my_booking", { p_booking: F.bookingB });
  expect(error).toBeNull();
  expect(Array.isArray(data) ? data : data ? [data] : []).toEqual([]);
  signIn(F.A);
  await show(<Booking />, { id: F.bookingB });
  await waitFor(() => expect(texts().length).toBeGreaterThan(0), { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 800));
  expect(texts().join(" ")).not.toMatch(/Court Two|Cancel booking/);
  expect(screen.queryByText("Cancel booking")).toBeNull();
});

test("S-2 a game's chat, read by someone outside the game: no message in the database answer, none on screen", async () => {
  const { data } = await device(E(5)).from("match_messages").select("body").eq("match_id", G);
  expect((data ?? []).map((m: { body: string }) => m.body)).toEqual([]);
  signIn(E(5));
  await show(<Chat />, { id: G });
  await new Promise((r) => setTimeout(r, 1500));
  expect(texts().join(" ")).not.toMatch(/SECRET-members-only-line/);
  // a member does see it (the test can see messages when they are allowed)
  const member = await device(E(2)).from("match_messages").select("body").eq("match_id", G);
  expect((member.data ?? []).map((m: { body: string }) => m.body)).toEqual(["SECRET-members-only-line"]);
});
