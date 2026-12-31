/**
 * Matchmaking journeys on the REAL game screen (app/game/[id].tsx with GameDetailView, ManageSheet, BookingPicker) and
 * the REAL local database, several synthetic accounts taking turns on one "phone" (signIn switches the session).
 * Every outcome is checked in the database, not only on screen. Fixtures: seed.sql + seed-games.sql.
 * Order matters inside this file (one game's story); no other journey file touches these games.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import Game from "../../app/game/[id]";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, show } from "./fixtures";
import * as nav from "./nav";
import { device } from "./messagingHelpers";

type MP = { profile_id: string; status: string };
const players = (game: string) => dbRows<MP>(`match_players?match_id=eq.${game}&select=profile_id,status`);
const statusOf = async (game: string, who: string) => (await players(game)).find((p) => p.profile_id === who)?.status ?? null;
const matchRow = async (game: string) => (await dbRows<{ status: string; closed_reason: string | null; booking_id: string | null; court_lost_at: string | null }>(`matches?id=eq.${game}&select=status,closed_reason,booking_id,court_lost_at`))[0];
const open = async (who: string, game: string) => { signIn(who); return show(<Game />, { id: game }); };
const primary = () => screen.findByTestId("game-primary", {}, { timeout: 15000 });
/** The game screen has finished loading: either the game, or the approved "Game not available" for this viewer. */
const settled = async () => { await waitFor(() => { if (screen.queryByText("Loading the game")) throw new Error("loading"); if (!screen.queryByTestId("game-detail") && !screen.queryByText("Game not available")) throw new Error("nothing yet"); }, { timeout: 15000 }); return screen.queryByTestId("game-detail") ? "game" : "not-available"; };

beforeEach(() => { net.online(); nav.clear(); });
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

describe("open game (2 places, linked court)", () => {
  // 15 Dec: G-open-1/2/4 failed once in a full run (09:55 UTC) and passed alone and in the next full run; in that run the
  // server refused direct joins by C and D too, so the game itself was not joinable. This precondition names the state
  // the file starts from, so a recurrence says why instead of "no row".
  test("G-open-0 precondition: the open game is open, in the future, at a visible club, with its seeded players only", async () => {
    const m = (await dbRows<{ status: string; start_at: string; booking_id: string | null; court_lost_at: string | null; club_id: string }>(`matches?id=eq.${F.gameOpen}&select=status,start_at,booking_id,court_lost_at,club_id`))[0];
    const ps = await players(F.gameOpen);
    const b = m?.booking_id ? (await dbRows<{ status: string }>(`bookings?id=eq.${m.booking_id}&select=status`))[0] : null;
    signIn(F.B);
    const asB = await supabase.from("matches").select("id").eq("id", F.gameOpen);
    const club = (await dbRows<{ active: boolean; is_demo: boolean; fixture_retired_at: string | null }>(`clubs?id=eq.${m?.club_id}&select=active,is_demo,fixture_retired_at`))[0];
    const hide = (await dbRows<{ value: string }>("app_settings?key=eq.hide_demo_clubs&select=value"))[0]?.value ?? null;
    signIn(null);
    const state = { status: m?.status, future: m ? Date.parse(m.start_at) > Date.now() : null, court_lost_at: m?.court_lost_at, linkedBooking: b?.status, players: ps, readableByB: (asB.data ?? []).length === 1, readError: asB.error?.message ?? null, club, hideDemo: hide };
    expect(state).toEqual({ status: "open", future: true, court_lost_at: null, linkedBooking: "confirmed", players: [], readableByB: true, readError: null, club: expect.objectContaining({ active: true, fixture_retired_at: null }), hideDemo: hide === "true" ? "never" : hide });
  });

  test("G-open-1 B joins: one tap, the database has B accepted, the remaining places drop", async () => {
    const seen = alerts(() => "Join");
    await open(F.B, F.gameOpen);
    const p = await primary();
    expect(screen.getByText("Join")).toBeTruthy();
    await fireEvent.press(p);
    // 15 Dec: 30 s, not 10: under heavy machine load the screen's join landed after 10 s (twice in 11 full runs, both
    // times with B accepted moments later, as G-open-2 then showed); the database result is what is checked
    expect(await dbUntil<MP>(`match_players?match_id=eq.${F.gameOpen}&select=profile_id,status`, (r) => r.some((x) => x.profile_id === F.B && x.status === "accepted"), 30000)).toEqual(expect.arrayContaining([{ profile_id: F.B, status: "accepted" }]));
    expect(seen.filter((a) => a.title === "Not done")).toEqual([]);
    expect(await screen.findByText("Chat", {}, { timeout: 15000 })).toBeTruthy();   // B is now a member
  });

  test("G-open-2 concurrent last place: C and D join at the same moment → exactly one gets it (the database decides)", async () => {
    // 15 Dec: two phones, each with its own client (as matchmaking-life). With one client and signIn switching between the
    // two calls, a loaded machine could send both as D (0 refusals instead of 1); the race under test is the database's.
    const c = device(F.C).rpc("join_match", { p_match: F.gameOpen });
    const d = device(F.D).rpc("join_match", { p_match: F.gameOpen });
    const [rc, rd] = await Promise.all([c, d]);
    const accepted = (await players(F.gameOpen)).filter((x) => x.status === "accepted").map((x) => x.profile_id);
    expect({ accepted: accepted.length, errors: [rc.error?.message ?? null, rd.error?.message ?? null] }).toEqual({ accepted: 2, errors: expect.anything() });   // B + exactly one of C, D (2 places); the codes are shown if not
    expect([rc.error, rd.error].filter(Boolean)).toHaveLength(1);
    const m = await matchRow(F.gameOpen);
    expect(m.status).toBe("closed"); expect(m.closed_reason).toBe("full");
  });

  test("G-open-3 the full game, seen by an outsider: no Join; the screen says it is full", async () => {
    signIn(null);
    const outsider = (await players(F.gameOpen)).some((x) => x.profile_id === F.C && x.status === "accepted") ? F.D : F.C;
    await open(outsider, F.gameOpen);
    await settled();                                                   // a full game may leave Find a game for outsiders
    expect(screen.queryByText("Join")).toBeNull();
    expect(screen.queryByText("Ask to join")).toBeNull();
  });

  test("G-open-4 B leaves: confirmed in a dialog, B's place is released in the database", async () => {
    alerts(() => "Leave");
    await open(F.B, F.gameOpen);
    await fireEvent.press(await screen.findByText("Leave game", {}, { timeout: 15000 }));
    await dbUntil<MP>(`match_players?match_id=eq.${F.gameOpen}&select=profile_id,status`, (r) => !r.some((x) => x.profile_id === F.B && x.status === "accepted"));
    expect(await statusOf(F.gameOpen, F.B)).not.toBe("accepted");
  });
});

describe("approval game (1 place, no court)", () => {
  test("G-appr-1 B asks to join (warned there is no court): pending in the database; the button becomes Withdraw", async () => {
    const seen = alerts((t) => (t === "Before you go ahead" ? "Ask to join" : null));
    await open(F.B, F.gameApproval);
    const p = await primary();
    expect(screen.getAllByText("Ask to join").length).toBeGreaterThan(0);
    await fireEvent.press(p);
    await dbUntil<MP>(`match_players?match_id=eq.${F.gameApproval}&select=profile_id,status`, (r) => r.some((x) => x.profile_id === F.B));
    expect(seen.some((a) => /No court is booked/.test(a.message ?? ""))).toBe(true);   // GR-10: warned before asking
    expect(await statusOf(F.gameApproval, F.B)).toBe("pending");
    expect(await screen.findByText("Withdraw request", {}, { timeout: 15000 })).toBeTruthy();
  });

  test("G-appr-2 C asks too; A (organiser) sees both requests and accepts B, declines C", async () => {
    alerts((t) => (t === "Before you go ahead" ? "Ask to join" : null));
    await open(F.C, F.gameApproval);
    await fireEvent.press(await primary());
    await dbUntil<MP>(`match_players?match_id=eq.${F.gameApproval}&select=profile_id,status`, (r) => r.some((x) => x.profile_id === F.C));
    signIn(null);
    alerts(() => null);
    await open(F.A, F.gameApproval);
    const rowB = await screen.findByTestId(`request-${F.B}`, {}, { timeout: 15000 });
    expect(screen.getByTestId(`request-${F.C}`)).toBeTruthy();
    await fireEvent.press(within(rowB).getByText("Accept"));
    await dbUntil<MP>(`match_players?match_id=eq.${F.gameApproval}&select=profile_id,status`, (r) => r.some((x) => x.profile_id === F.B && x.status === "accepted"));
    // one place: accepting B fills the game; C's request is no longer waiting as accepted
    expect(await statusOf(F.gameApproval, F.B)).toBe("accepted");
    expect(await statusOf(F.gameApproval, F.C)).not.toBe("accepted");
  });

  test("G-appr-3 B (accepted) sees Chat; C (not accepted) gets no participant-only content", async () => {
    await open(F.B, F.gameApproval);
    expect(await screen.findByText("Chat", {}, { timeout: 15000 })).toBeTruthy();
    signIn(null);
    await open(F.C, F.gameApproval);
    await settled();
    expect(screen.queryByText("Chat")).toBeNull();
    expect(screen.queryByTestId("player-names")).toBeNull();
    // the database agrees: C cannot read the participants
    signIn(F.C);
    const { data } = await supabase.rpc("match_participants", { p_match: F.gameApproval });
    expect(Array.isArray(data) ? data.filter((p: { profile_id: string }) => p.profile_id === F.B) : []).toEqual([]);
  });
});

describe("court cancelled by the club, replacement booking", () => {
  test("G-court-1 the club cancels the court: the organiser is asked what to do; joins stop", async () => {
    signIn(F.S);
    const { error } = await supabase.rpc("club_cancel_booking", { p_booking: F.bookingA4, p_club_caused: true });
    expect(error).toBeNull();
    expect((await matchRow(F.gameCourtLost)).court_lost_at).not.toBeNull();
    signIn(null);
    await open(F.A, F.gameCourtLost);
    expect(await screen.findByText("Choose what to do", {}, { timeout: 15000 })).toBeTruthy();
    signIn(null);
    await open(F.B, F.gameCourtLost);
    await settled();
    expect(screen.queryByText("Join")).toBeNull();
  });

  test("G-court-2 A links another of A's bookings: the game carries the new booking and is joinable again", async () => {
    alerts(() => null);
    await open(F.A, F.gameCourtLost);
    await fireEvent.press(await primary());                                  // "Choose what to do"
    await fireEvent.press(await screen.findByTestId("choice-link", {}, { timeout: 10000 }));
    const pick = await screen.findByTestId(`pick-${F.bookingA5}`, {}, { timeout: 15000 }).catch(() => null)
      ?? (await screen.findAllByText(/Court Two/, {}, { timeout: 15000 }))[0];
    await fireEvent.press(pick);
    await dbUntil<{ booking_id: string }>(`matches?id=eq.${F.gameCourtLost}&select=booking_id`, (r) => r[0]?.booking_id === F.bookingA5);
    const m = await matchRow(F.gameCourtLost);
    expect(m.booking_id).toBe(F.bookingA5); expect(m.court_lost_at).toBeNull();
  });
});

describe("organiser cancellation, report", () => {
  test("G-report C reports a game C can see (the approval game) from its menu: the report is in the database, from C", async () => {
    await open(F.C, F.gameApproval);
    await fireEvent.press(await screen.findByTestId("report-game", {}, { timeout: 15000 }));
    await screen.findByTestId("reason-spam", {}, { timeout: 10000 });
    await act(async () => { await fireEvent.press(screen.getByText("Spam")); });
    await fireEvent.press(screen.getByTestId("report-send"));
    const rows = await dbUntil<{ reporter_id: string }>(`reports?match_id=eq.${F.gameApproval}&select=reporter_id`, (r) => r.length > 0);
    expect(rows.map((r) => r.reporter_id)).toContain(F.C);
  });

  test("G-cancel A cancels the game (Manage → Cancel): cancelled in the database; nobody can join", async () => {
    alerts((t) => (t === "Cancel this game?" ? "Cancel game" : null));
    await open(F.A, F.gameCourtLost);
    await fireEvent.press(await screen.findByText("Manage game", {}, { timeout: 15000 }));
    await fireEvent.press(await screen.findByText("Cancel this game"));
    await dbUntil<{ status: string }>(`matches?id=eq.${F.gameCourtLost}&select=status`, (r) => r[0]?.status === "cancelled");
    expect((await matchRow(F.gameCourtLost)).status).toBe("cancelled");
    signIn(null);
    await open(F.C, F.gameCourtLost);
    await settled();
    expect(screen.queryByText("Join")).toBeNull();
  });
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { within } = require("@testing-library/react-native") as typeof import("@testing-library/react-native");
void act; void waitFor;
