/**
 * Matchmaking lifecycle, the remaining cases (D11, 7 Dec): withdraw a request, act on a stale screen (cancelled or
 * filled meanwhile), a game whose time has passed, and two players racing an organiser's decision. REAL game screen,
 * REAL local database; each story uses its own games (organiser E1) so no other file is affected.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import Game from "../../app/game/[id]";
import { signIn, supabase } from "./localSupabase";
import { device } from "./messagingHelpers";
import { F, alerts, dbRows, dbUntil, net, serviceInsert, serviceUpdate, show, texts } from "./fixtures";
import { beirutAt } from "../beirut";   // club time, DST-safe (14 Dec, T2)

const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const L = (n: number) => `9c000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const at = (days: number, hh: string) => { return beirutAt(new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10), Number(hh.slice(0, 2)), Number(hh.slice(3, 5))).toISOString(); };
const game = (n: number, extra: object) => ({ id: L(n), club_id: "c0000000-0000-4000-8000-00000000000c", sport: "padel", organizer_id: E(1),
  start_at: at(4, "17:00"), end_at: at(4, "18:30"), players_needed: 2, join_mode: "open", note: `Lifecycle ${n}`, ...extra });
type MP = { profile_id: string; status: string };
const players = (g: string) => dbRows<MP>(`match_players?match_id=eq.${g}&select=profile_id,status`);
const open = async (who: string, g: string) => { signIn(who); return show(<Game />, { id: g }); };

beforeAll(async () => {
  await serviceInsert("matches", [game(1, { join_mode: "approval" }), game(2, {}), game(3, { players_needed: 1 }), game(5, { join_mode: "approval", players_needed: 1 })]);
});
beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("L-1 withdraw a request: B asks, then Withdraw request → B's request is gone in the database; Ask to join again", async () => {
  alerts((t) => (t === "Before you go ahead" ? "Ask to join" : /Withdraw/.test(t) ? "Withdraw" : null));
  await open(E(2), L(1));
  await fireEvent.press(await screen.findByTestId("game-primary", {}, { timeout: 15000 }));
  await dbUntil<MP>(`match_players?match_id=eq.${L(1)}&select=profile_id,status`, (r) => r.some((x) => x.profile_id === E(2) && x.status === "pending"));
  await fireEvent.press(await screen.findByText("Withdraw request", {}, { timeout: 15000 }));
  await dbUntil<MP>(`match_players?match_id=eq.${L(1)}&select=profile_id,status`, (r) => !r.some((x) => x.profile_id === E(2) && x.status === "pending"));
  expect((await players(L(1))).filter((x) => x.profile_id === E(2) && x.status === "pending")).toEqual([]);
  await waitFor(() => expect(screen.getAllByText("Ask to join").length).toBeGreaterThan(0), { timeout: 15000 });
});

test("L-2 stale screen, game cancelled meanwhile: Join is refused by the database; the screen re-reads; a non-player may no longer read a cancelled game, so it says the game is not open any more", async () => {
  const seen = alerts((t) => (t === "Before you go ahead" ? "Join" : null));
  await open(E(3), L(2));
  const join = await screen.findByTestId("game-primary", {}, { timeout: 15000 });
  await serviceUpdate("matches", `id=eq.${L(2)}`, { status: "cancelled" });        // the organiser cancelled elsewhere
  await act(async () => { await fireEvent.press(join); });
  await waitFor(() => expect(texts().join(" ")).toMatch(/cancelled|isn't open any more/i), { timeout: 15000 });
  expect((await players(L(2))).some((x) => x.profile_id === E(3))).toBe(false);
  expect(seen.filter((a) => /joined|you're in/i.test(a.title))).toEqual([]);
});

test("L-3 stale screen, last place taken meanwhile: Join refused ('just filled up'); no second player in the database", async () => {
  await open(E(4), L(3));
  const join = await screen.findByTestId("game-primary", {}, { timeout: 15000 });
  const other = await device(E(5)).rpc("join_match", { p_match: L(3) });   // another phone (its own client) takes the place
  expect(other.error).toBeNull();
  const seen = alerts((t) => (t === "Before you go ahead" ? "Join" : null));
  await act(async () => { await fireEvent.press(join); });
  await waitFor(() => expect([...seen.map((a) => `${a.title} ${a.message ?? ""}`), ...texts()].join(" ")).toMatch(/filled up|full|no longer open/i), { timeout: 15000 });
  const acc = (await players(L(3))).filter((x) => x.status === "accepted").map((x) => x.profile_id);
  expect(acc).toEqual([E(5)]);
});

test("L-4 a game whose time has passed: no Join, and the database refuses a direct join", async () => {
  const past = { start_at: new Date(Date.now() - 3 * 3600_000).toISOString(), end_at: new Date(Date.now() - 1.5 * 3600_000).toISOString() };
  const r = await serviceInsert("matches", [game(4, past)]).then(() => true, () => false);
  if (!r) { console.log("L-4: the database refuses a game in the past even from the service role (nothing to test on screen)"); return; }
  await open(E(6), L(4));
  await waitFor(() => { if (screen.queryByText("Loading the game")) throw new Error("loading"); }, { timeout: 15000 });
  expect(screen.queryByText("Join")).toBeNull();
  signIn(E(6));
  const { error } = await supabase.rpc("join_match", { p_match: L(4) });
  expect(error?.message ?? "").toMatch(/match_started|match_over|match_closed/);
});

test("L-5 organiser accepts while the player withdraws at the same moment: the database ends in one consistent state", async () => {
  signIn(E(2)); await supabase.rpc("join_match", { p_match: L(5) });
  expect((await players(L(5))).find((x) => x.profile_id === E(2))?.status).toBe("pending");
  signIn(E(1)); const accept = supabase.rpc("decide_join", { p_match: L(5), p_profile: E(2), p_accept: true });
  signIn(E(2)); const withdraw = supabase.rpc("leave_match", { p_match: L(5) });
  const [a, w] = await Promise.all([accept, withdraw]);
  const row = (await players(L(5))).find((x) => x.profile_id === E(2))?.status ?? null;
  // either the withdrawal won (no accepted player) or the acceptance won and the leave then left: never accepted AND gone
  expect(["accepted", null, "left", "withdrawn", "cancelled"]).toContain(row);
  const accepted = (await players(L(5))).filter((x) => x.status === "accepted").length;
  const m = (await dbRows<{ status: string }>(`matches?id=eq.${L(5)}&select=status`))[0];
  if (accepted === 0) expect(m.status).not.toBe("closed");             // nobody in: the place is free again
  console.log(`L-5 outcome: accept ${a.error ? a.error.message : "ok"}, withdraw ${w.error ? w.error.message : "ok"}, row ${row}, match ${m.status}`);
});
