/**
 * Largest-text findings from the Galaxy A17 (18 Nov, F1–F4). Android reports a cut-off text's full
 * string to the test tools, so truncation cannot be asserted on the device; these tests pin the
 * causes instead, and the emulator screenshots at 360 dp × text 1.6 and 2.0 show the result.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: jest.fn() }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
const dims = { width: 360, height: 800, scale: 3, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => dims }));

import { Platform } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { ClubCard, PRICE_BESIDE_NAME_MAX_SCALE, priceStacked } from "../app/(tabs)/courts";
import { fireEvent } from "@testing-library/react-native";
import { Row } from "../app/(tabs)/bookings";
import { TimeTile, tileLabel, SELECTED_WORD_MAX_SCALE } from "../components/TimeTile";
import { HEADER_MAX_FONT_SCALE, WrappingHeaderTitle, wrappingTitle } from "../components/HeaderTitle";

const LONG = "Batroun Padel & Tennis Club of North Lebanon";
afterEach(() => { dims.fontScale = 1; });

describe("F1 Courts card", () => {
  it("shows the club name with no line limit", async () => {
    const club = { id: "c1", name: LONG, slug: "b", town: "Batroun", priceFrom: 20, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120, cancelCutoffHours: 6, isDemo: false, courtCount: 5, sports: ["padel"], starts: [] };
    await render(<ClubCard club={club} date="2026-11-19" sport={null} cover={null} />);
    expect(screen.getByText(LONG).props.numberOfLines).toBeUndefined();
  });
});

describe("F2 Bookings row", () => {
  it("shows the club name with no line limit, past and upcoming", async () => {
    const r = { kind: "booking" as const, id: "b1", start_at: "2026-11-19T08:00:00Z", end_at: "2026-11-19T09:30:00Z", club_name: LONG, club_slug: "b", timezone: "Asia/Beirut", title: "Padel 1", status: "cancelled", role: null };
    await render(<><Row r={r} /><Row r={r} past /></>);
    for (const t of screen.getAllByText(LONG)) expect(t.props.numberOfLines).toBeUndefined();
  });
});

describe("F3 club screen title", () => {
  it("Android: wraps to two lines, capped so two lines fit the 56 dp bar", async () => {
    await render(<WrappingHeaderTitle>{LONG}</WrappingHeaderTitle>);
    const t = screen.getByText(LONG);
    expect(t.props.numberOfLines).toBe(2);
    expect(t.props.maxFontSizeMultiplier).toBe(HEADER_MAX_FONT_SCALE);
    expect(2 * 21 * HEADER_MAX_FONT_SCALE).toBeLessThanOrEqual(52); // two lines inside the bar
    expect(t.props.accessibilityRole).toBe("header");
  });

  it("is used on Android only; iOS keeps the standard title", () => {
    const os = Platform.OS;
    try {
      (Platform as { OS: string }).OS = "android";
      expect(wrappingTitle(LONG)).toEqual({ title: LONG, headerTitle: expect.any(Function) });
      (Platform as { OS: string }).OS = "ios";
      expect(wrappingTitle(LONG)).toEqual({ title: LONG });
    } finally { (Platform as { OS: string }).OS = os; }
  });
});

describe("F4 selected time tile", () => {
  it("keeps the word up to the scale where it still fits, drops it above", () => {
    expect(tileLabel("selected", "$30", 2, 1)).toBe("$30 · selected");
    expect(tileLabel("selected", "$30", 2, SELECTED_WORD_MAX_SCALE)).toBe("$30 · selected");
    expect(tileLabel("selected", "$30", 2, 1.6)).toBe("$30");
    expect(tileLabel("selected", null, 2, 2)).toBe("");
    // other states unchanged at any size
    for (const fs of [1, 1.6, 2]) {
      expect(tileLabel("free", "$30", 3, fs)).toBe("$30 · 3 courts");
      expect(tileLabel("limited", "$30", 1, fs)).toBe("$30 · 1 court free");
      expect(tileLabel("booked", "$30", 0, fs)).toBe("Not free");
    }
  });

  it("at the largest text: no 'selected' word on the tile, still filled with the tick, still announced as selected", async () => {
    dims.fontScale = 1.6;
    await render(<TimeTile time="08:00" price="$30" freeCourts={5} selected onPress={() => {}} />);
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(screen.getByText("$30")).toBeTruthy();
    const b = screen.getByRole("button", { name: "08:00, $30, 5 courts free, selected" });
    expect(b.props.accessibilityState).toMatchObject({ selected: true });
  });

  it("at normal text: unchanged", async () => {
    await render(<TimeTile time="08:00" price="$30" freeCourts={5} selected onPress={() => {}} />);
    expect(screen.getByText("$30 · selected")).toBeTruthy();
  });
});

describe("F1 Courts card at the largest text", () => {
  const club = { id: "c1", name: LONG, slug: "b", town: "Batroun", priceFrom: 20, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120, cancelCutoffHours: 6, isDemo: false, courtCount: 5, sports: ["padel"], starts: [] };
  const direction = async () => {
    const { StyleSheet } = jest.requireActual("react-native");
    return StyleSheet.flatten(screen.getByTestId("club-name-row").props.style).flexDirection;
  };
  it("price beside the name up to 1.3x", async () => {
    dims.fontScale = PRICE_BESIDE_NAME_MAX_SCALE;
    await render(<ClubCard club={club} date="2026-11-19" sport={null} cover={null} />);
    expect(await direction()).toBe("row");
  });
  it("price under the name above it, so the name gets the full width", async () => {
    dims.fontScale = 1.6;
    await render(<ClubCard club={club} date="2026-11-19" sport={null} cover={null} />);
    expect(await direction()).toBeUndefined(); // column
    expect(screen.getByText(LONG)).toBeTruthy();
    expect(screen.getByText(/from/)).toBeTruthy();
  });
});

describe("F5 booking panel wording never breaks inside a unit", () => {
  // Imported here so the module list above stays as it was.
  const { unit, timeRange, joinParts } = jest.requireActual("../lib/panelText") as typeof import("../lib/panelText");
  const breakable = (s: string) => /[ \t\n]/.test(s) || /[–-](?!⁠)/.test(s.replace(/⁠[–-]⁠/g, ""));

  it("time range: no break point inside, reads the same", () => {
    const r = timeRange("08:00", "09:30");
    expect(breakable(r)).toBe(false);
    expect(r.replace(/⁠/g, "")).toBe("08:00–09:30");
  });

  it("date and duration are single units", () => {
    expect(unit("Thu 19 Nov")).toBe("Thu 19 Nov");
    expect(unit("1 h 30")).not.toMatch(/ /);
  });

  it("details: a line can break only after a dot", () => {
    const s = joinParts(["Padel", "Padel 1", "1 h 30"]);
    expect(s).toBe("Padel · Padel 1 · 1 h 30");
    expect(s.split(" ").length - 1).toBe(2); // the only ordinary spaces follow a dot
    expect(s.replace(/ /g, " ")).toBe("Padel · Padel 1 · 1 h 30");
  });
});

describe("F7 booking confirmation ticket", () => {
  const { Ticket, TicketRow, TICKET_TIME_MAX_SCALE } = jest.requireActual("../components/Ticket") as typeof import("../components/Ticket");
  const { StyleSheet } = jest.requireActual("react-native");
  const ticket = () => render(
    <Ticket date="Thursday 19 November" start="08:00" end="09:30" sport={{ key: "padel", label: "Padel" }}>
      <TicketRow label="Club" value="Sample Club" last />
    </Ticket>
  );

  it("start time: one line, follows text size only up to 1.2x, shrinks rather than breaking", async () => {
    await ticket();
    const t = screen.getByTestId("ticket-start");
    expect(t.props.children).toBe("08:00"); // the whole time, unchanged
    expect(t.props.numberOfLines).toBe(1);
    expect(t.props.adjustsFontSizeToFit).toBe(true);
    expect(t.props.maxFontSizeMultiplier).toBe(TICKET_TIME_MAX_SCALE);
    expect(TICKET_TIME_MAX_SCALE).toBeLessThanOrEqual(1.2);
    // still the largest text on the ticket, so it stays prominent
    const f = StyleSheet.flatten(t.props.style);
    // Inter (MatchSlot, 3 Dec) is ~25% wider than the former narrow face: 50/54 keeps the old width
    expect(f.fontSize).toBe(50);
    expect(f.lineHeight).toBe(54);
  });

  it("screen readers get the full date and times", async () => {
    await ticket();
    expect(screen.getByLabelText("Thursday 19 November, 08:00 to 09:30")).toBeTruthy();
    expect(screen.getByText("to 09:30")).toBeTruthy();
  });

  it("sport pill grows with its text instead of clipping it; 28 dp as before at normal size", async () => {
    await ticket();
    const pill = StyleSheet.flatten(screen.getByTestId("ticket-sport").props.style);
    expect(pill.height).toBeUndefined();
    expect(pill.minHeight).toBe(28);
    expect(screen.getByText("Padel")).toBeTruthy();
  });
});

describe("Courts card on a narrow phone (Android test, 5 Dec: the club name wrapped over four lines)", () => {
  const club = { id: "c1", name: "Batroun Padel & Tennis Club", slug: "b", town: "Batroun", priceFrom: 20, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120, cancelCutoffHours: 6, isDemo: false, courtCount: 5, sports: ["padel"], starts: [] };
  const direction = () => jest.requireActual("react-native").StyleSheet.flatten(screen.getByTestId("club-name-row").props.style).flexDirection;
  const layout = async (width: number) => { await fireEvent(screen.getByTestId("club-name-column"), "layout", { nativeEvent: { layout: { width, height: 60, x: 0, y: 0 } } }); };

  it("the name column of a 360-410 dp phone (about 190-230 dp): the price goes under the name, giving it the full width", async () => {
    await render(<ClubCard club={club} date="2026-11-19" sport={null} cover={null} />);
    await layout(196);
    expect(direction()).not.toBe("row");
    expect(screen.getByText("Batroun Padel & Tennis Club")).toBeTruthy();
    expect(screen.getByText("$20")).toBeTruthy();       // the price is still shown
  });
  it("a wide screen keeps the price beside the name", async () => {
    await render(<ClubCard club={club} date="2026-11-19" sport={null} cover={null} />);
    await layout(420);
    expect(direction()).toBe("row");
  });
  it("the rule: beside only if the name keeps at least 150 dp (scaled with text size); large text always stacks", () => {
    expect(priceStacked(0, 1)).toBe(false);             // before the first layout: unchanged
    expect(priceStacked(196, 1)).toBe(true);
    expect(priceStacked(246, 1)).toBe(false);
    expect(priceStacked(300, 1.2)).toBe(false);
    expect(priceStacked(280, 1.2)).toBe(true);
    expect(priceStacked(1000, PRICE_BESIDE_NAME_MAX_SCALE + 0.01)).toBe(true);
  });
});
