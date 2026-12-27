/**
 * Coaches in the app (M4, pilot readiness 30 Nov): the directory and the coach page read only coaches_directory,
 * coach_card and coach_availability (signed-in only, as on the website), never write, and handle signed-out, loading,
 * failed, empty, one club's coaches, several clubs and a coach without a WhatsApp number.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockPush = jest.fn();
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/coaches", useLocalSearchParams: () => mockParams.current }));
const mockSession = { current: { status: "signed-in", session: { user: { id: "me" } } } as unknown };
jest.mock("../lib/session", () => ({ useSession: () => mockSession.current }));

import type { ReactNode } from "react";
import { Linking, StyleSheet } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { OFFLINE_BODY, coachesAt, levelsLine, pickClub, priceLine, sportsLine, weekRows, whatsappLink, type CoachCard, type CoachRow } from "../lib/coaches";
import Coaches from "../app/coaches/index";
import Coach, { AVAILABILITY_NOTE, NO_NUMBER, OPEN_FAILED } from "../app/coaches/[id]";
import { ClubCoachesLink } from "../components/ClubCoachesLink";

const rpc = supabase.rpc as jest.Mock;
/** A server before s12: no coach_search (the directory answers); 18 Dec. */
const directoryOnly = (data: unknown) => rpc.mockImplementation(async (fn: string) => fn === "coach_search" ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } } : { data, error: null });
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>;
}
const row = (o: Partial<CoachRow>): CoachRow => ({
  coach_id: "k1", name: "Rami Khoury", sports: ["padel"], levels: ["beginner"], price_usd: 25, whatsapp: "70 123 456",
  club_id: "c1", club_name: "Batroun Padel Club", club_slug: "batroun", town: "Batroun", ...o,
});
const CARD: CoachCard = {
  coach_id: "k1", name: "Rami Khoury", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], price_usd: 25,
  bio: "Ten years coaching juniors and adults.", whatsapp: "70 123 456",
  clubs: [{ id: "c1", name: "Batroun Padel Club", slug: "batroun", timezone: "Asia/Beirut" }, { id: "c2", name: "Tripoli Courts", slug: "tripoli", timezone: "Asia/Beirut" }],
};
/** profiles(name) and sports catalogue reads; `name` may be a promise to delay the profile read */
function tables(name: string | null | Promise<string | null> = "Adam") {
  from.mockImplementation((t: string) => {
    const chain = {
      select: () => chain, eq: () => chain, order: async () => ({ data: [{ code: "padel", name_en: "Padel", active: true }, { code: "tennis", name_en: "Tennis", active: true }], error: null }),
      maybeSingle: async () => ({ data: t === "profiles" ? { name: await name } : null, error: null }),
    };
    return chain;
  });
}
beforeEach(() => {
  rpc.mockReset(); from.mockReset(); mockPush.mockReset(); mockParams.current = {};
  mockSession.current = { status: "signed-in", session: { user: { id: "me" } } };
  tables();
  onlineManager.setOnline(true);
});
afterEach(() => onlineManager.setOnline(true));

describe("pure helpers", () => {
  it("price in whole dollars an hour; sports and levels in words", () => {
    expect(priceLine(25)).toBe("$25/h");
    expect(priceLine("30.00")).toBe("$30/h");
    expect(sportsLine(["padel", "table_tennis"])).toBe("Padel, Table tennis");
    expect(levelsLine(["beginner", "advanced"])).toBe("Beginner, Advanced");
  });
  it("one club's coaches, or everyone", () => {
    const rows = [row({}), row({ coach_id: "k2", club_id: "c2" })];
    expect(coachesAt(rows, "c2").map((r) => r.coach_id)).toEqual(["k2"]);
    expect(coachesAt(rows, undefined)).toHaveLength(2);
    expect(coachesAt(undefined, "c1")).toEqual([]);
  });
  it("the club shown: the one asked for, else the first; none without a card", () => {
    expect(pickClub(CARD, "c2")?.id).toBe("c2");
    expect(pickClub(CARD, "nope")?.id).toBe("c1");
    expect(pickClub(null, "c1")).toBeUndefined();
  });
  it("seven days from today, each day's windows in time order, empty days kept", () => {
    const w = weekRows("2026-11-30", [
      { day: "2026-12-01", start_time: "18:00:00", end_time: "20:00:00", source: "weekly" },
      { day: "2026-12-01", start_time: "09:00:00", end_time: "11:00:00", source: "weekly" },
      { day: "2026-12-09", start_time: "09:00:00", end_time: "10:00:00", source: "weekly" },   // outside the week
    ]);
    expect(w.map((d) => d.day)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(w[0].times).toEqual([]);
    expect(w[1].times).toEqual(["09:00–11:00", "18:00–20:00"]);
  });
  it("WhatsApp: Lebanese number to wa.me with the website's message; no usable number → no link", () => {
    const link = whatsappLink(CARD, "Batroun Padel Club", "Adam")!;
    expect(link.startsWith("https://wa.me/96170123456?text=")).toBe(true);
    expect(decodeURIComponent(link.split("text=")[1])).toBe("Hi Rami Khoury, I found you on MatchSlot (Batroun Padel Club). I'd like to book a session.\nAdam");
    const unsigned = decodeURIComponent(whatsappLink(CARD, null, null)!.split("text=")[1]);
    expect(unsigned).toBe("Hi Rami Khoury, I found you on MatchSlot. I'd like to book a session.");   // no name: no signature line
    expect(decodeURIComponent(whatsappLink(CARD, null, "  ")!.split("text=")[1])).not.toContain("—");
    expect(decodeURIComponent(whatsappLink({ name: null, whatsapp: "70 123 456" }, null, "Adam")!.split("text=")[1])).toMatch(/^Hi, I found you/);
    expect(whatsappLink({ name: "X", whatsapp: null }, null, null)).toBeNull();
    expect(whatsappLink({ name: "X", whatsapp: "12" }, null, null)).toBeNull();
  });
});

describe("the directory", () => {
  it("signed out: asks to sign in and makes no call", async () => {
    mockSession.current = { status: "signed-out" };
    await render(wrap(<Coaches />));
    expect(screen.getByText("Find a coach")).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("lists coaches with sports, club, town and price; a row opens the coach for that club", async () => {
    directoryOnly([row({}), row({ coach_id: "k2", name: null, club_id: "c2", club_name: "Tripoli Courts", town: null, price_usd: 30, sports: ["tennis"] })]);
    await render(wrap(<Coaches />));
    expect(await screen.findByText("Rami Khoury")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("coaches_directory");
    expect(screen.getByText("Batroun Padel Club · Batroun")).toBeTruthy();
    expect(screen.getByText("Coach")).toBeTruthy();                 // a coach without a name
    expect(screen.getByText("$30/h")).toBeTruthy();
    fireEvent.press(screen.getByTestId("coach-k1"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/coaches/[id]", params: { id: "k1", club: "c1" } });
  });
  it("?club= shows only that club's coaches", async () => {
    mockParams.current = { club: "c2" };
    rpc.mockResolvedValue({ data: [row({}), row({ coach_id: "k2", club_id: "c2", name: "Lea" })], error: null });
    await render(wrap(<Coaches />));
    expect(await screen.findByText("Lea")).toBeTruthy();
    expect(screen.queryByText("Rami Khoury")).toBeNull();
  });
  it("18 Dec (s12): one row per coach with every place; an independent coach opens without a club", async () => {
    directoryOnly([row({}), row({ club_id: "c2", club_name: "Tripoli Courts", town: "Tripoli" }),
      row({ coach_id: "k3", name: "Nour", club_id: null, club_name: null, club_slug: null, town: "Koura", price_usd: null, sports: ["tennis"], levels: ["advanced"] })]);
    await render(wrap(<Coaches />));
    expect(await screen.findByText("Batroun Padel Club · Batroun · Tripoli Courts · Tripoli")).toBeTruthy();
    expect(screen.getAllByText("Rami Khoury")).toHaveLength(1);
    expect(screen.getByText("Independent · Koura")).toBeTruthy();
    expect(screen.getByText("Price on request")).toBeTruthy();
    fireEvent.press(screen.getByTestId("coach-k3"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/coaches/[id]", params: { id: "k3" } });
  });
  it("26 Dec UX: one Filters button names the choices; they wrap in a panel (no sideways scroll); Clear and a count", async () => {
    directoryOnly([row({ price_usd: 40, levels: ["beginner"] }),
      row({ coach_id: "k3", name: "Nour", club_id: null, club_name: null, club_slug: null, town: "Koura", price_usd: 20, sports: ["tennis"], levels: ["advanced"] })]);
    await render(wrap(<Coaches />));
    await screen.findByText("Nour");
    expect(screen.getByTestId("coach-filter-summary").props.children).toBe("All coaches");
    expect(screen.queryByTestId("coach-filters-panel")).toBeNull();
    expect(screen.queryByTestId("coach-f-clear")).toBeNull();
    expect(require("node:fs").readFileSync(require("node:path").join(__dirname, "../app/coaches/index.tsx"), "utf8")).not.toMatch(/horizontal/);
    await act(async () => { fireEvent.press(screen.getByTestId("coach-filters-toggle")); });
    expect(screen.getByTestId("coach-filters-panel")).toBeTruthy();
    expect(screen.getByTestId("coach-f-sport-tennis")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-sport-tennis")); });
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-price-30")); });
    expect(screen.getByTestId("coach-filter-summary").props.children).toBe("Tennis · Up to $30");
    expect(screen.getByTestId("coach-f-count").props.children.join("")).toBe("1 of 2");
    expect(screen.queryByText("Rami Khoury")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-filters-toggle")); });   // Done
    expect(screen.queryByTestId("coach-filters-panel")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-clear")); });
    expect(screen.getByTestId("coach-filter-summary").props.children).toBe("All coaches");
    expect(screen.getByText("Rami Khoury")).toBeTruthy();
  });
  it("18 Dec: search by town, then filters (independent, level, price); Clear shows all again", async () => {
    directoryOnly([row({ price_usd: 40, levels: ["beginner"] }),
      row({ coach_id: "k3", name: "Nour", club_id: null, club_name: null, club_slug: null, town: "Koura", price_usd: 20, sports: ["tennis"], levels: ["advanced"] })]);
    await render(wrap(<Coaches />));
    await screen.findByText("Nour");
    await act(async () => { fireEvent.changeText(screen.getByTestId("coach-search"), "kour"); });
    expect(screen.queryByText("Rami Khoury")).toBeNull();
    expect(screen.getByText("Nour")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-clear")); });
    await act(async () => { fireEvent.press(screen.getByTestId("coach-filters-toggle")); });   // 26 Dec UX: choices behind Filters
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-kind-club")); });
    expect(screen.queryByText("Nour")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-kind-club")); });
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-price-30")); });
    expect(screen.queryByText("Rami Khoury")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-level-beginner")); });
    expect(screen.getByText("No coach matches")).toBeTruthy();
  });
  it("s12 coach_search: one row per coach, From the cheapest lesson, group lessons filter, search by district", async () => {
    rpc.mockImplementation(async (fn: string) => fn !== "coach_search" ? { data: [], error: null } : { data: [
      { coach_id: "k1", name: "Rami Khoury", sports: ["padel"], levels: ["beginner"], price_usd: 40, from_usd: "25.00", group_lessons: true, town: "Tripoli", district: "Tripoli",
        governorate: "North", independent: true, clubs: [{ id: "c1", name: "Batroun Padel Club", slug: "b" }], whatsapp: null, profile_id: "p1", photo_version: null },
      { coach_id: "k2", name: "Lea", sports: ["tennis"], levels: ["advanced"], price_usd: 30, from_usd: null, group_lessons: false, town: "Zgharta", district: "Zgharta",
        governorate: "North", independent: true, clubs: [], whatsapp: null, profile_id: "p2", photo_version: null }], error: null });
    await render(wrap(<Coaches />));
    expect(await screen.findByText("Independent · Tripoli · Batroun Padel Club")).toBeTruthy();
    expect(screen.getByText("From $25")).toBeTruthy();
    expect(screen.getByText("$30/h")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("coach_search", { p_sport: null, p_level: null, p_governorate: null, p_district: null, p_max_price: null, p_query: null });
    await act(async () => { fireEvent.press(screen.getByTestId("coach-filters-toggle")); });   // 26 Dec UX: choices behind Filters
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-group")); });
    expect(screen.queryByText("Lea")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("coach-f-group")); });
    await act(async () => { fireEvent.changeText(screen.getByTestId("coach-search"), "zghar"); });
    expect(screen.queryByText("Rami Khoury")).toBeNull();
    expect(screen.getByText("Lea")).toBeTruthy();
  });
  it("none: an empty state, not a blank screen", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await render(wrap(<Coaches />));
    expect(await screen.findByText("No coaches listed yet")).toBeTruthy();
  });
  it("offline before anything loaded: says so (no endless spinner), makes no call, and loads on reconnect", async () => {
    onlineManager.setOnline(false);
    rpc.mockResolvedValue({ data: [row({})], error: null });
    await render(wrap(<Coaches />));
    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.getByText(OFFLINE_BODY)).toBeTruthy();
    expect(screen.queryByLabelText("Loading coaches")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await act(async () => { onlineManager.setOnline(true); });
    expect(await screen.findByText("Rami Khoury")).toBeTruthy();
  });
  it("a failed read says so and offers Try again, which reads again", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom", code: "500" } });
    await render(wrap(<Coaches />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    rpc.mockResolvedValueOnce({ data: [row({})], error: null });
    fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Rami Khoury")).toBeTruthy();
  });
});

describe("the coach page", () => {
  function answers(card: CoachCard | null, windows: unknown[] = []) {
    rpc.mockImplementation(async (fn: string) => fn === "coach_card" ? { data: card ? [card] : [], error: null }
      : fn === "coach_availability" ? { data: windows, error: null } : { data: [], error: null });
  }
  it("shows the coach, the club's next 7 days and the note; WhatsApp opens with the player's name", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD, [{ day: "2026-12-01", start_time: "18:00:00", end_time: "20:00:00", source: "weekly" }]);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(wrap(<Coach />));
    expect(await screen.findByText("Ten years coaching juniors and adults.")).toBeTruthy();
    expect(screen.getByText("Padel, Tennis · Beginner, Intermediate")).toBeTruthy();
    expect(await screen.findByText("Next 7 days at Batroun Padel Club")).toBeTruthy();
    expect(screen.getByText(AVAILABILITY_NOTE)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("coach_availability", expect.objectContaining({ p_coach: "k1", p_club: "c1", p_days: 7 }));
    await waitFor(() => expect(from).toHaveBeenCalledWith("profiles"));
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain("\nAdam");
    open.mockRestore();
  });
  // #267 (0116): Report this coach, from the coach page; never on one's own coach page
  it("Report this coach: a reason and note go to report_content('coach', coach id)", async () => {
    mockParams.current = { id: "k1" };
    answers(CARD);
    await render(wrap(<Coach />));
    await fireEvent.press(await screen.findByTestId("report-coach"));
    await fireEvent.press(await screen.findByTestId("reason-abuse"));
    await fireEvent.changeText(screen.getByLabelText("Note for the report"), "  rude at the session ");
    await fireEvent.press(screen.getByText("Send report"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("report_content", { p_kind: "coach", p_target: "k1", p_reason: "abuse", p_note: "rude at the session" }));
  });
  it("my own coach page: no Report link", async () => {
    mockParams.current = { id: "k1" };
    rpc.mockImplementation(async (fn: string) => fn === "coach_card" ? { data: [CARD], error: null } : fn === "my_coach_id" ? { data: "k1", error: null } : { data: [], error: null });
    await render(wrap(<Coach />));
    expect(await screen.findByText("Ten years coaching juniors and adults.")).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_coach_id"));
    await waitFor(() => expect(screen.queryByTestId("report-coach")).toBeNull());
  });
  it("several clubs: choosing another club reads that club's week", async () => {
    mockParams.current = { id: "k1" };
    answers(CARD);
    await render(wrap(<Coach />));
    expect(await screen.findByText("Next 7 days at Batroun Padel Club")).toBeTruthy();
    fireEvent.press(screen.getByTestId("coach-club-c2"));
    expect(await screen.findByText("Next 7 days at Tripoli Courts")).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("coach_availability", expect.objectContaining({ p_club: "c2" })));
  });
  it("no usable number: says so instead of a button that cannot work", async () => {
    mockParams.current = { id: "k1" };
    answers({ ...CARD, whatsapp: null });
    await render(wrap(<Coach />));
    expect(await screen.findByTestId("coach-no-number")).toBeTruthy();
    expect(screen.getByText(NO_NUMBER)).toBeTruthy();
    expect(screen.queryByTestId("coach-whatsapp")).toBeNull();
  });
  it("offline before the coach loaded: says so, and loads on reconnect", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD);
    onlineManager.setOnline(false);
    await render(wrap(<Coach />));
    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.queryByLabelText("Loading coach")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await act(async () => { onlineManager.setOnline(true); });
    expect(await screen.findByText("Ten years coaching juniors and adults.")).toBeTruthy();
  });
  it("the name is still loading: the button waits, then the message is signed with it", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD);
    let give!: (n: string) => void;
    tables(new Promise<string | null>((r) => { give = r; }));
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(wrap(<Coach />));
    await screen.findByText("Ten years coaching juniors and adults.");
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    expect(open).not.toHaveBeenCalled();                                   // no unsigned message while the name loads
    await act(async () => { give("Adam"); });
    await waitFor(() => expect(screen.getByTestId("coach-whatsapp").props.accessibilityState?.busy).toBeFalsy());
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toMatch(/\nAdam$/);
    open.mockRestore();
  });
  it("a profile without a name: the message goes without a signature", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD);
    tables(null);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(wrap(<Coach />));
    await screen.findByText("Ten years coaching juniors and adults.");
    await waitFor(() => expect(from).toHaveBeenCalledWith("profiles"));
    await waitFor(() => expect(screen.getByTestId("coach-whatsapp").props.accessibilityState?.busy).toBeFalsy());
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    const text = decodeURIComponent(String(open.mock.calls[0][0]));
    expect(text).toMatch(/book a session\.$/);
    expect(text).not.toContain("—");
    open.mockRestore();
  });
  it("the page scrolls clear of the WhatsApp footer at its measured height (large text, error line): nothing is left under it", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD, []);
    await render(wrap(<Coach />));
    const footer = await screen.findByTestId("coach-footer");
    await act(async () => { footer.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 212 } } }); });
    const style = StyleSheet.flatten(screen.getByTestId("coach-page").props.contentContainerStyle);
    expect(style.paddingBottom).toBeGreaterThanOrEqual(212);
  });

  it("WhatsApp cannot be opened: says so instead of failing silently, and a retry clears it", async () => {
    mockParams.current = { id: "k1", club: "c1" };
    answers(CARD);
    const open = jest.spyOn(Linking, "openURL").mockRejectedValueOnce(new Error("No app")).mockResolvedValueOnce(undefined);
    await render(wrap(<Coach />));
    await screen.findByText("Ten years coaching juniors and adults.");
    await waitFor(() => expect(screen.getByTestId("coach-whatsapp").props.accessibilityState?.busy).toBeFalsy());
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    expect(await screen.findByText(OPEN_FAILED)).toBeTruthy();
    fireEvent.press(screen.getByTestId("coach-whatsapp"));
    await waitFor(() => expect(screen.queryByTestId("coach-whatsapp-failed")).toBeNull());
    expect(open).toHaveBeenCalledTimes(2);
    open.mockRestore();
  });
  it("a coach no longer listed: Coach not found", async () => {
    mockParams.current = { id: "gone" };
    answers(null);
    await render(wrap(<Coach />));
    expect(await screen.findByText("Coach not found")).toBeTruthy();
  });
  it("signed out: asks to sign in and makes no call", async () => {
    mockSession.current = { status: "signed-out" };
    mockParams.current = { id: "k1" };
    await render(wrap(<Coach />));
    expect(screen.getByText("Find a coach")).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the club page link", () => {
  it("shows the number of the club's coaches and opens them", async () => {
    rpc.mockResolvedValue({ data: [row({}), row({ coach_id: "k2" }), row({ coach_id: "k3", club_id: "c9" })], error: null });
    await render(wrap(<ClubCoachesLink clubId="c1" signedIn />));
    expect(await screen.findByText("2 coaches")).toBeTruthy();
    fireEvent.press(screen.getByTestId("club-coaches"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/coaches", params: { club: "c1" } });
  });
  it("nothing for a club without coaches, or signed out", async () => {
    rpc.mockResolvedValue({ data: [row({ club_id: "c9" })], error: null });
    await render(wrap(<ClubCoachesLink clubId="c1" signedIn />));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId("club-coaches")).toBeNull();
    rpc.mockClear();
    await render(wrap(<ClubCoachesLink clubId="c1" signedIn={false} />));
    expect(screen.queryByTestId("club-coaches")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});
