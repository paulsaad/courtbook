/**
 * Club management from the phone (16 Dec, Paul's decision 3): the Courts, Prices and Club information screens and the
 * owner's Publish / Hide, against a fake server answering like the website's calls. The calls themselves are proven
 * on a real database in localdbClubApplications (new club → courts → prices → information → map point → publish).
 */
type Row = Record<string, unknown>;
const mockDb = {
  hold: {} as Partial<Record<string, Promise<void>>>,   // 18 Dec: an rpc held open until the test releases it
  courts: [] as Row[], rules: [] as Row[],
  club: { name: "نادي الأرز Cedars", description: "", arrival_notes: "", address: "طرابلس، شارع المعرض", has_parking: false, has_changing_rooms: false, has_showers: false,
    has_equipment_rental: false, has_cafe: false, has_floodlights: false, has_drinking_water: false, contact_phone: "+961 6 123 456", contact_email: "",
    open_time: "08:00:00", close_time: "23:00:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 24, hold_minutes: 10,
    booking_window_days: 14, location_url: null, town_id: "town-1", lat: null, lng: null } as Row,
  calls: [] as { fn: string; args: unknown }[], refuse: {} as Record<string, { message: string; code?: string }>,
  onb: [{ state: "approved", item: "courts", required: true, ok: true, detail: null }],
};
const mockDesk = {
  club: { club_id: "club-1", name: "Cedars", slug: "cedars", rank: "owner" }, useSample: false, account: "u-1", memberships: [], membershipsState: "ok",
  source: {
    club: async () => ({ kind: "ok", value: { club: { slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 24, payment_mode: "at_desk" }, courts: [] } }),
    onboarding: async () => ({ kind: "ok", value: mockDb.onb }),
  },
};
const mockNav = { push: jest.fn(), replace: jest.fn() };
jest.mock("expo-router", () => ({ useRouter: () => mockNav, router: mockNav, Redirect: () => null }));
jest.mock("../lib/desk/context", () => ({ useDesk: () => mockDesk, deskKey: (_d: unknown, k: string) => ["desk", k] }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useCourtSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useLessonSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useGameSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useSportName: () => (c: string) => c }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c }));
jest.mock("../components/MapPointPicker", () => ({ MapPointPicker: ({ onPick }: { onPick: (p: { lat: number; lng: number }) => void }) => {
  const { Pressable, Text } = require("react-native");
  return <Pressable testID="fake-map-pick" onPress={() => onPick({ lat: 34.4367, lng: 35.8497 })}><Text>map</Text></Pressable>;
} }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}) }));
jest.mock("../lib/supabase", () => {
  const answer = (fn: string, data: unknown) => (mockDb.refuse[fn] ? { data: null, error: mockDb.refuse[fn] } : { data, error: null });
  const from = (t: string) => ({
    select: () => ({ eq: (_c: string, v: unknown) => ({ order: async () => answer(`select:${t}`,
      t === "courts" ? mockDb.courts.filter((k) => k.club_id === v) : t === "price_rules" ? mockDb.rules : t === "clubs" ? [mockDb.club] : []) }) }),
    insert: (row: Row) => ({ select: async () => { mockDb.calls.push({ fn: `insert:${t}`, args: row }); if (mockDb.refuse[`insert:${t}`]) return answer(`insert:${t}`, null);
      const k = { id: `k-${mockDb.courts.length + 1}`, active: true, ...row }; mockDb.courts.push(k); return { data: [k], error: null }; } }),
    update: (row: Row) => ({ eq: (_c: string, id: unknown) => ({ select: async () => { mockDb.calls.push({ fn: `update:${t}`, args: { id, ...row } });
      const k = mockDb.courts.find((x) => x.id === id); if (k) Object.assign(k, row); return { data: k ? [{ id }] : [], error: null }; } }) }),
  });
  return { supabase: { from, rpc: async (fn: string, args: Row) => { mockDb.calls.push({ fn, args }); if (mockDb.hold[fn]) await mockDb.hold[fn]; return answer(fn, null); } } };
});

import { Alert } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import Courts from "../app/desk/courts";
import Prices, { formFrom } from "../app/desk/prices";
import ClubInfo from "../app/desk/club-info";
import Settings from "../app/desk/settings";

let qc: QueryClient;
let alert: jest.SpyInstance;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockDb.courts = [{ id: "k-1", club_id: "club-1", name: "Court 1", sport: "padel", surface: null, active: true, sort: 1 }];
  mockDb.rules = []; mockDb.calls = []; mockDb.refuse = {}; mockDb.hold = {};
  mockDb.onb = [{ state: "approved", item: "courts", required: true, ok: true, detail: null }];
  mockDesk.club.rank = "owner";
  alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => { const b = (buttons ?? []).find((x) => x.style !== "cancel"); b?.onPress?.(); });
});
afterEach(() => alert.mockRestore());
const wrap = (el: React.ReactElement) => <QueryClientProvider client={qc}>{el}</QueryClientProvider>;
const press = async (id: string) => { await fireEvent.press(screen.getByTestId(id)); await act(async () => {}); };
const calls = (fn: string) => mockDb.calls.filter((c) => c.fn === fn).map((c) => c.args as Row);

it("Courts: add a court (name, sport, surface) and it is listed", async () => {
  await render(wrap(<Courts />));
  await screen.findByTestId("desk-courts");
  await fireEvent.changeText(screen.getByTestId("court-new-name"), "Court 2");
  await press("court-new-sport-tennis");
  await fireEvent.changeText(screen.getByTestId("court-new-surface"), "Clay");
  await press("court-add");
  expect(calls("insert:courts")).toEqual([{ club_id: "club-1", name: "Court 2", sport: "tennis", surface: "Clay", sort: 2 }]);
  expect(await screen.findByText("Court 2")).toBeTruthy();
  expect(screen.getByTestId("courts-outcome").props.children).toBe("Saved.");
});

it("Courts: a duplicate name is refused in words; out of service asks first and keeps the court", async () => {
  mockDb.refuse["insert:courts"] = { message: "duplicate key value violates unique constraint", code: "23505" };
  await render(wrap(<Courts />));
  await screen.findByTestId("desk-courts");
  await fireEvent.changeText(screen.getByTestId("court-new-name"), "Court 1");
  await press("court-add");
  expect(screen.getByText("A court with this name already exists. Choose another name.")).toBeTruthy();
  await press("court-0");
  await press("court-toggle");
  expect(alert).toHaveBeenCalledWith("Take Court 1 out of service?", expect.stringContaining("Bookings already made stay valid"), expect.anything());
  expect(calls("update:courts")).toEqual([{ id: "k-1", active: false }]);
  expect(mockDb.courts).toHaveLength(1);
});

it("Prices: the form starts from the club's prices; saving replaces them after asking; a server refusal is said in words", async () => {
  mockDb.rules = [
    { weekday_mask: 127, start_time: "08:00:00", end_time: "18:00:00", price_usd: "20", court_id: null },
    { weekday_mask: 31, start_time: "18:00:00", end_time: "23:00:00", price_usd: "30", court_id: null },
    { weekday_mask: 96, start_time: "18:00:00", end_time: "23:00:00", price_usd: "20", court_id: null },
  ];
  expect(formFrom(mockDb.rules.map((r) => ({ ...r, price_usd: Number(r.price_usd) })) as never)).toEqual({ base: "20", peaks: [{ start: "18:00", end: "23:00", price: "30", days: 31 }] });
  await render(wrap(<Prices />));
  await screen.findByTestId("desk-prices");
  expect(screen.getByTestId("price-base").props.value).toBe("20");
  await fireEvent.changeText(screen.getByTestId("price-base"), "25");
  await press("prices-save");
  expect(alert).toHaveBeenCalledWith("Replace the club's prices?", expect.any(String), expect.anything());
  expect(calls("set_club_base_prices")).toEqual([{ p_club: "club-1", p_base: 25, p_peaks: [{ start: "18:00", end: "23:00", price: 30, days: 31 }], p_replace: true }]);
  mockDb.refuse.set_club_base_prices = { message: "peaks_overlap" };
  await press("peak-add");
  await fireEvent.changeText(screen.getByTestId("peak-1-price"), "35");
  await press("prices-save");
  expect(screen.getByTestId("prices-outcome").props.children).toBe("Two busy-hour prices overlap on the same day. Change one of them.");
});

it("Prices: nothing is sent while a value is unreadable", async () => {
  await render(wrap(<Prices />));
  await screen.findByTestId("prices-none");
  await fireEvent.changeText(screen.getByTestId("price-base"), "twenty");
  await press("prices-save");
  expect(calls("set_club_base_prices")).toEqual([]);
  expect(screen.getByText("Enter the price per booking hour, for example 20.")).toBeTruthy();
});

it("Club information: venue keeps Arabic text exactly; the map point and booking rules send the other settings back unchanged", async () => {
  await render(wrap(<ClubInfo />));
  await screen.findByTestId("desk-club-info");
  expect(screen.getByText("نادي الأرز Cedars")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("info-description"), "ملاعب بادل مغطاة");
  await press("info-fac-parking");
  await press("info-save-venue");
  expect(calls("set_club_venue")[0]).toMatchObject({ p_club: "club-1", p_description: "ملاعب بادل مغطاة", p_address: "طرابلس، شارع المعرض", p_parking: true, p_showers: false });
  await press("info-set-point");
  await press("fake-map-pick");
  // s11 (0157): each section through its own call; the server keeps the other section's current values
  expect(calls("set_club_location")[0]).toEqual({ p_club: "club-1", p_location: null, p_town: "town-1", p_lat: 34.4367, p_lng: 35.8497 });
  await press("info-slot-60");
  await fireEvent.changeText(screen.getByTestId("info-max"), "180");
  await press("info-save-rules");
  expect(calls("set_club_hours")[0]).toEqual({ p_club: "club-1", p_open: "08:00:00", p_close: "23:00:00", p_slot: 60, p_min: 60, p_max: 180, p_cutoff: 24, p_hold: 10, p_window: 14 });
  expect(calls("update_club_settings")).toHaveLength(0);
  mockDb.refuse.set_club_contact = { message: 'new row for relation "clubs" violates check constraint "clubs_contact_phone_check"', code: "23514" };
  await fireEvent.changeText(screen.getByTestId("info-phone"), "12");
  await press("info-save-contact");
  expect(screen.getByTestId("info-outcome-contact").props.children).toBe("Check the phone number and e-mail.");
});

it("18 Dec (the website's shared-save defect): each section keeps its own result, marks its own unsaved edits, and names what it saves", async () => {
  await render(wrap(<ClubInfo />));
  await screen.findByTestId("desk-club-info");
  expect(screen.getByText("Save description and facilities")).toBeTruthy();
  expect(screen.getByText("Save contact")).toBeTruthy();
  expect(screen.getByText("Save booking rules")).toBeTruthy();
  expect(screen.queryByText("Unsaved changes in this section.")).toBeNull();
  await fireEvent.changeText(screen.getByTestId("info-phone"), "+961 6 999 999");
  expect(screen.getByTestId("info-unsaved-contact")).toBeTruthy();
  expect(screen.queryByTestId("info-unsaved-venue")).toBeNull();
  expect(screen.queryByTestId("info-unsaved-rules")).toBeNull();
  await press("info-fac-parking");
  await press("info-save-venue");
  expect(calls("set_club_venue")).toHaveLength(1);
  expect(calls("set_club_contact")).toHaveLength(0);                             // the contact's edit is not saved by the venue's Save
  mockDb.refuse.set_club_contact = { message: 'new row for relation "clubs" violates check constraint "clubs_contact_phone_check"', code: "23514" };
  await press("info-save-contact");
  expect(screen.getByTestId("info-outcome-contact").props.children).toBe("Check the phone number and e-mail.");
  expect(screen.getByTestId("info-outcome-venue")).toBeTruthy();                // the venue's own result stays
  await fireEvent.changeText(screen.getByTestId("info-phone"), "+961 6 999 998");
  expect(screen.queryByTestId("info-outcome-contact")).toBeNull();               // editing clears that section's old result only
  expect(screen.getByTestId("info-outcome-venue")).toBeTruthy();
});

it("18 Dec: a save in one section never discards another section's unsaved edits (the form is not rebuilt)", async () => {
  await render(wrap(<ClubInfo />));
  await screen.findByTestId("desk-club-info");
  await fireEvent.changeText(screen.getByTestId("info-phone"), "+961 6 555 555");
  await fireEvent.changeText(screen.getByTestId("info-max"), "150");
  await press("info-fac-parking");
  await press("info-save-venue");                                                // saves, then the club is read again
  await act(async () => {});
  expect(screen.getByTestId("info-phone").props.value).toBe("+961 6 555 555");   // still there
  expect(screen.getByTestId("info-max").props.value).toBe("150");
  expect(screen.getByTestId("info-unsaved-contact")).toBeTruthy();
  expect(screen.getByTestId("info-outcome-venue")).toBeTruthy();                // "Saved." stays visible
});

it("18 Dec: Prices keeps an unsaved price through a background refresh (e.g. returning to the app), and shows Saved. after saving", async () => {
  await render(wrap(<Prices />));
  await screen.findByTestId("prices-none");
  await fireEvent.changeText(screen.getByTestId("price-base"), "25");
  await act(async () => { await qc.invalidateQueries(); });
  await act(async () => {});
  expect(screen.getByTestId("price-base").props.value).toBe("25");
  await press("prices-save");
  await act(async () => {});
  expect(calls("set_club_base_prices")).toHaveLength(1);
  expect(screen.getByTestId("prices-outcome").props.children).toBe("Saved.");
});

it("18 Dec: two saves never overlap (the rules and the map point both rewrite the club's settings)", async () => {
  await render(wrap(<ClubInfo />));
  await screen.findByTestId("desk-club-info");
  let release!: () => void;
  mockDb.hold.set_club_hours = new Promise<void>((r) => { release = r; });
  await press("info-slot-60");
  await fireEvent.press(screen.getByTestId("info-save-rules"));                 // held open
  await act(async () => {});
  await fireEvent.press(screen.getByTestId("info-set-point"));                  // disabled while the rules save runs
  await fireEvent.press(screen.getByTestId("info-save-contact"));
  await act(async () => {});
  expect(screen.queryByTestId("fake-map-pick")).toBeNull();
  expect(calls("set_club_hours")).toHaveLength(1);
  expect(calls("set_club_location")).toHaveLength(0);
  expect(calls("set_club_contact")).toHaveLength(0);
  await act(async () => { release(); });
  await act(async () => {});
  await press("info-set-point");
  await press("fake-map-pick");
  expect(calls("set_club_location")).toHaveLength(1);
});

it("Paul 16 Dec: cancellation notice 0-168 hours, checked on the phone and by the server (0152), in plain words", async () => {
  await render(wrap(<ClubInfo />));
  await screen.findByTestId("desk-club-info");
  const before = calls("set_club_hours").length;
  await fireEvent.changeText(screen.getByTestId("info-cutoff"), "169");
  await press("info-save-rules");
  expect(calls("set_club_hours")).toHaveLength(before);                    // never sent
  expect(screen.getByTestId("info-outcome-rules").props.children).toBe("The cancellation notice must be between 0 and 168 hours (7 days).");
  await fireEvent.changeText(screen.getByTestId("info-cutoff"), "168");
  await press("info-save-rules");
  expect(calls("set_club_hours").at(-1)).toMatchObject({ p_cutoff: 168 });
  await fireEvent.changeText(screen.getByTestId("info-cutoff"), "0");
  await press("info-save-rules");
  expect(calls("set_club_hours").at(-1)).toMatchObject({ p_cutoff: 0 });
  // an older phone's value refused by the server's own check: the same words, never the database's
  mockDb.refuse.set_club_hours = { message: 'new row for relation "clubs" violates check constraint "clubs_cancel_cutoff_hours_max"', code: "23514" };
  await fireEvent.changeText(screen.getByTestId("info-cutoff"), "48");
  await press("info-save-rules");
  expect(screen.getByTestId("info-outcome-rules").props.children).toBe("The cancellation notice must be between 0 and 168 hours (7 days).");
  expect(screen.getByText(/new clubs start at 6/)).toBeTruthy();
});

it("Settings: managers get the phone management entries; the checklist opens the right screen; the owner publishes an approved club", async () => {
  mockDb.onb = [{ state: "approved", item: "prices", required: true, ok: false, detail: null }, { state: "approved", item: "courts", required: true, ok: true, detail: null }];
  await render(wrap(<Settings />));
  await screen.findByTestId("desk-settings");
  expect(screen.getByTestId("manage-courts")).toBeTruthy();
  expect(screen.queryByText(/on the website for now/)).toBeNull();
  await press("setup-prices");
  expect(mockNav.push).toHaveBeenCalledWith("/desk/prices");
  expect(screen.getByTestId("publish-on").props.accessibilityState).toMatchObject({ disabled: true });   // a required item is missing
});

it("Settings: publish, then hide with a reason; a manager is never offered publication", async () => {
  const r1 = await render(wrap(<Settings />));
  await screen.findByTestId("publish");
  await press("publish-on");
  expect(calls("club_set_published")).toEqual([{ p_club: "club-1", p_published: true, p_reason: null }]);
  mockDb.onb = [{ state: "published", item: "courts", required: true, ok: true, detail: null }];
  await act(async () => { await qc.invalidateQueries(); });
  await screen.findByTestId("publish-hide");
  await press("publish-hide");
  await fireEvent.changeText(screen.getByTestId("publish-reason"), "Closed for renovation");
  await press("publish-off");
  expect(calls("club_set_published")[1]).toEqual({ p_club: "club-1", p_published: false, p_reason: "Closed for renovation" });
  await r1.unmount();
  mockDesk.club.rank = "manager";
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(wrap(<Settings />));
  await screen.findByTestId("desk-settings");
  expect(screen.queryByTestId("publish")).toBeNull();
});
