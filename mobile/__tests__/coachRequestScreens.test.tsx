/**
 * Lesson requests on screen (isolated development, COACH-BOOKING-PLAN.md): hidden while the server lacks the functions;
 * player requests from the coach page; player withdraws in My lessons; coach accepts or declines in Today.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/coaches", useLocalSearchParams: () => mockParams.current, useFocusEffect: jest.fn() }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "token-1" }));

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { shiftDate, todayIn, clubLocalToUtc } from "@shared/time";
import Coach from "../app/coaches/[id]";
import MyLessons from "../app/my-lessons";
import Today from "../app/coach-ws/today";
import { SENT_TEXT } from "../components/coach/RequestLessonSheet";
import { STATUS_LABEL } from "../lib/coach/requests";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (ui: ReactNode) => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></SafeAreaProvider>;
const tomorrow = shiftDate(todayIn("Asia/Beirut"), 1);
const CARD = { coach_id: "k1", name: "Rami Khoury", sports: ["padel"], levels: ["beginner"], price_usd: 25, bio: "Coach.", whatsapp: "70123456",
  clubs: [{ id: "c1", name: "North Coast Padel (test)", slug: "ncp", timezone: "Asia/Beirut" }] };
const OFFERING = { id: "o1", kind: "individual", sport: "padel", minutes: 60, price_usd: "25.00", capacity: null };
const req = (o: Record<string, unknown> = {}) => ({ id: "r1", role: "player", coach_id: "k1", coach_name: "Rami Khoury", player_name: "Maya", sport: "padel", minutes: 60,
  price_usd: 25, starts_at: clubLocalToUtc(tomorrow, "18:00", "Asia/Beirut").toISOString(), place: "North Coast Padel (test)", note: "First time",
  status: "pending", decline_reason: null, lesson_id: null, rev: 2, expires_at: "2099-01-01T00:00:00Z", ...o });

function tables() {
  from.mockImplementation((t: string) => {
    const rows = t === "coach_offerings" ? [OFFERING] : t === "sports" ? [{ code: "padel", name_en: "Padel", active: true }] : [];
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "gte", "lt", "lte", "is", "neq"]) chain[k] = () => chain;
    chain.order = async () => ({ data: rows, error: null });
    chain.maybeSingle = async () => ({ data: t === "profiles" ? { name: "Maya" } : null, error: null });
    chain.then = (res: (v: unknown) => unknown) => res({ data: rows, error: null });
    return chain;
  });
}
function server(requests: unknown, extra: Record<string, unknown> = {}) {
  rpc.mockImplementation(async (fn: string) => {
    if (fn in extra) return extra[fn];
    if (fn === "my_lesson_requests") return requests;
    if (fn === "coach_card") return { data: [CARD], error: null };
    if (fn === "coach_availability") return { data: [{ day: tomorrow, start_time: "18:00:00", end_time: "20:00:00", source: "weekly" }], error: null };
    // CR-2: the sheet's times come from coach_free_times (tomorrow 18:00–20:00 Beirut = 16:00–18:00 UTC in winter)
    if (fn === "coach_free_times") return { data: [{ starts_at: clubLocalToUtc(tomorrow, "18:00", "Asia/Beirut").toISOString(), ends_at: clubLocalToUtc(tomorrow, "20:00", "Asia/Beirut").toISOString() }], error: null };
    if (fn === "my_coach_id") return { data: null, error: null };
    return { data: [], error: null };
  });
}
beforeEach(() => { rpc.mockReset(); from.mockReset(); tables(); onlineManager.setOnline(true); mockParams.current = { id: "k1", club: "c1" }; });

describe("coach page", () => {
  it("server without the request functions (PGRST202): no Request button, WhatsApp stays the main action", async () => {
    server({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await render(wrap(<Coach />));
    expect(await screen.findByText("Coach.")).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_lesson_requests", {}));
    expect(screen.queryByTestId("coach-request")).toBeNull();
    expect(screen.getByTestId("coach-whatsapp")).toBeTruthy();
  });
  it("request: lesson → day → start → note → Send; one call with the token, the club time and the note; then 'sent'", async () => {
    server({ data: [], error: null }, { request_lesson: { data: "r9", error: null } });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    expect(screen.getByTestId("request-time-18:00")).toBeTruthy();
    expect(screen.getByTestId("request-time-19:00")).toBeTruthy();
    expect(screen.queryByTestId("request-time-19:30")).toBeNull();   // a 60-minute lesson must end by 20:00
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:30")); });
    await fireEvent.changeText(screen.getByTestId("request-note"), "  Beginner  ");
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(rpc).toHaveBeenCalledWith("request_lesson", { p_coach: "k1", p_offering: "o1", p_start: clubLocalToUtc(tomorrow, "18:30", "Asia/Beirut").toISOString(),
      p_place_club: "c1", p_note: "Beginner", p_token: "token-1" });
    expect(screen.getByTestId("request-sent").props.children).toBe(SENT_TEXT);
  });
  it("a refusal is shown in words and nothing else happens", async () => {
    server({ data: [], error: null }, { request_lesson: { data: null, error: { message: "coach_time_taken" } } });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:00")); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(screen.getByTestId("request-problem").props.children).toBe("The coach is no longer free at that time. Choose another time.");
    expect(screen.queryByTestId("request-sent")).toBeNull();
  });
  it("WS14 (0173): the club stopped taking lessons: the words, never 'sent', Send off for that place, the coach re-read; a second tap sends nothing", async () => {
    server({ data: [], error: null }, { request_lesson: { data: null, error: { message: "place_unavailable" } } });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:00")); });
    const sends = () => rpc.mock.calls.filter((c: unknown[]) => c[0] === "request_lesson").length;
    const cardReads = () => rpc.mock.calls.filter((c: unknown[]) => c[0] === "coach_card").length;
    const before = cardReads();
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(screen.getByTestId("request-problem").props.children).toBe("This club isn't taking lessons right now. Choose another place.");
    expect(screen.queryByTestId("request-sent")).toBeNull();
    expect(sends()).toBe(1);
    expect(cardReads()).toBeGreaterThan(before);   // the coach's places are read again
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(sends()).toBe(1);
  });
  it("a request already waiting with THIS coach: the sheet says so and Send stays off", async () => {
    server({ data: [req({ id: "a" })], error: null });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    expect(screen.getByTestId("request-full").props.children).toMatch(/request waiting with this coach/);
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:00")); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(rpc).not.toHaveBeenCalledWith("request_lesson", expect.anything());
  });
  it("3 requests already waiting (other coaches): the sheet says so and Send stays off (nothing is sent)", async () => {
    server({ data: [req({ id: "a", coach_id: "x1" }), req({ id: "b", coach_id: "x2" }), req({ id: "c", coach_id: "x3" })], error: null });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    expect(screen.getByTestId("request-full").props.children).toMatch(/already have 3 requests waiting/);
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:00")); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(rpc).not.toHaveBeenCalledWith("request_lesson", expect.anything());
  });
  it("two waiting and one expired (server not yet ticked): one more may be sent; the expiry is said before sending", async () => {
    server({ data: [req({ id: "a", coach_id: "x1" }), req({ id: "b", coach_id: "x2" }), req({ id: "c", expires_at: "2020-01-01T00:00:00Z" })], error: null }, { request_lesson: { data: "r9", error: null } });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    expect(screen.queryByTestId("request-full")).toBeNull();
    await act(async () => { fireEvent.press(await screen.findByTestId(`request-day-${tomorrow}`)); });
    await act(async () => { fireEvent.press(screen.getByTestId("request-time-18:00")); });
    expect(screen.getByTestId("request-expiry").props.children).toMatch(/^If Rami Khoury doesn't answer by .+ \d\d:\d\d, the request expires\.$/);
    await act(async () => { fireEvent.press(screen.getByTestId("request-send")); });
    expect(rpc).toHaveBeenCalledWith("request_lesson", expect.objectContaining({ p_offering: "o1" }));
  });
  it("group offerings are never offered for a request", async () => {
    from.mockImplementation((t: string) => {
      const rows = t === "coach_offerings" ? [OFFERING, { ...OFFERING, id: "g1", kind: "group", capacity: 4 }] : t === "sports" ? [{ code: "padel", name_en: "Padel", active: true }] : [];
      const chain: Record<string, unknown> = {};
      for (const k of ["select", "eq", "in", "gte", "lt", "lte", "is", "neq"]) chain[k] = () => chain;
      chain.order = async () => ({ data: rows, error: null });
      chain.maybeSingle = async () => ({ data: null, error: null });
      chain.then = (res: (v: unknown) => unknown) => res({ data: rows, error: null });
      return chain;
    });
    server({ data: [], error: null });
    await render(wrap(<Coach />));
    await act(async () => { fireEvent.press(await screen.findByTestId("coach-request")); });
    expect(screen.queryByTestId("request-offering-g1")).toBeNull();
  });
  it("my own coach page: no Request button", async () => {
    server({ data: [], error: null }, { my_coach_id: { data: "k1", error: null } });
    await render(wrap(<Coach />));
    expect(await screen.findByText("Coach.")).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_coach_id"));
    expect(screen.queryByTestId("coach-request")).toBeNull();
  });
});

describe("My lessons (player)", () => {
  it("a waiting request shows its status and can be withdrawn", async () => {
    server({ data: [req()], error: null }, { my_lessons: { data: [], error: null }, withdraw_lesson_request: { data: null, error: null } });
    await render(wrap(<MyLessons />));
    expect((await screen.findByTestId("request-status-r1")).props.children).toContain(STATUS_LABEL.pending);
    await act(async () => { fireEvent.press(screen.getByTestId("request-withdraw-r1")); });
    expect(rpc).toHaveBeenCalledWith("withdraw_lesson_request", { p_request: "r1" });
  });
  it("a waiting request says when it expires; one past its expiry shows as expired with no Withdraw", async () => {
    server({ data: [req(), req({ id: "r3", expires_at: "2020-01-01T00:00:00Z" })], error: null }, { my_lessons: { data: [], error: null } });
    await render(wrap(<MyLessons />));
    expect((await screen.findByTestId("request-until-r1")).props.children).toMatch(/^Expires .+ if not answered$/);
    expect(screen.getByTestId("request-status-r3").props.children).toContain(STATUS_LABEL.expired);
    expect(screen.queryByTestId("request-withdraw-r3")).toBeNull();
  });
  it("a declined request shows the coach's reason", async () => {
    server({ data: [req({ status: "declined", decline_reason: "Fully booked" })], error: null }, { my_lessons: { data: [], error: null } });
    await render(wrap(<MyLessons />));
    expect((await screen.findByTestId("request-status-r1")).props.children).toEqual([STATUS_LABEL.declined, ": Fully booked"]);
    expect(screen.queryByTestId("request-withdraw-r1")).toBeNull();
  });
});

describe("coach workspace Today", () => {
  it("accept sends the revision and reloads; decline asks for a reason first", async () => {
    server({ data: [req({ role: "coach" }), req({ id: "r2", role: "coach" })], error: null },
      { decide_lesson_request: { data: "L1", error: null }, my_lessons: { data: [], error: null } });
    await render(wrap(<Today />));
    await act(async () => { fireEvent.press(await screen.findByTestId("request-accept-r1")); });
    expect(rpc).toHaveBeenCalledWith("decide_lesson_request", { p_request: "r1", p_accept: true, p_reason: null, p_rev: 2 });
    await act(async () => { fireEvent.press(screen.getByTestId("request-decline-r2")); });
    await act(async () => { fireEvent.press(screen.getByTestId("decline-reason-Fully booked")); });
    expect(rpc).toHaveBeenCalledWith("decide_lesson_request", { p_request: "r2", p_accept: false, p_reason: "Fully booked", p_rev: 2 });
  });
  it("nothing to answer or no server support: no Requests section", async () => {
    server({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await render(wrap(<Today />));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_lesson_requests", {}));
    expect(screen.queryByText(/Requests/)).toBeNull();
  });
});
