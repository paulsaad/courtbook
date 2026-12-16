/**
 * WS2/WS3 (16 Dec): the registration screens against a fake server that answers like 0151 (the real contract is
 * proven in localdbClubApplications). Form → draft → review → send; status texts; changes requested; approved → club
 * mode; withdrawn; Profile's entry; and "not available yet" before 0151 is on the server.
 */
type App = Record<string, unknown>;
const mockServer = { available: true, apps: [] as App[], calls: [] as { fn: string; args: Record<string, unknown> }[] };
const mockNav = { push: jest.fn(), replace: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockNav.push(...a), replace: (...a: unknown[]) => mockNav.replace(...a) },
  useLocalSearchParams: () => mockNav.params, usePathname: () => "/register-club" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-1" } } }) }));
jest.mock("../lib/accountKey", () => ({ useAccountKey: () => "u-1" }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }] }));
jest.mock("../lib/clubDirectory", () => ({ useAreaList: () => ({ data: [{ code: "north", name_en: "North", districts: [{ code: "batroun", name_en: "Batroun" }] }], isError: false }) }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}) }));
jest.mock("../components/MapPointPicker", () => ({ MapPointPicker: () => null }));
// 0151 v2 rules: a registration number OR a public reference; the owner's name and phone when the owner authorised the applicant
const missing = (a: App) => ["club_name", "sports", "town", "address", "contact_phone", "applicant_role", "verification", "owner_details", "declaration"].filter((k) =>
  k === "sports" ? !(a.sports as string[] | undefined)?.length : k === "town" ? !a.town_id : k === "declaration" ? !a.declared
    : k === "verification" ? !a.verification_ref && !a.public_reference
    : k === "owner_details" ? a.applicant_role === "manager_authorized" && (!a.owner_name || !a.owner_phone) : !a[k]);
const view = (a: App) => ({ ...a, missing: missing(a), editable: a.status === "draft" || a.status === "changes_requested" });
jest.mock("../lib/supabase", () => ({
  supabase: {
    from: (table: string) => table === "clubs"
      ? { select: () => ({ eq: () => ({ ilike: (_c: string, q: string) => ({ order: () => ({ limit: async () => ({ data: q.includes("Ced") ? [{ id: "club-9", name: "Cedars Padel", towns: { name_en: "Batroun" } }] : [], error: null }) }) }) }) }) }
      : { select: () => ({ eq: () => ({ order: async () => ({ data: [{ id: "t-1", name_en: "Batroun" }], error: null }) }) }) },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      mockServer.calls.push({ fn, args });
      if (!mockServer.available) return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } };
      if (fn === "my_club_applications") return { data: mockServer.apps.map(view), error: null };
      if (fn === "save_club_application") {
        const f = args.p_fields as App;
        let a = mockServer.apps.find((x) => x.id === args.p_id);
        if (a && a.version !== args.p_version) return { data: null, error: { message: "changed_elsewhere" } };
        if (!a) { a = { id: "app-1", status: "draft", version: 1, sports: [], declared: false, town: null, kind: f.kind ?? "new_club", target_club_id: f.target_club_id ?? null }; mockServer.apps.unshift(a); }
        else a.version = (a.version as number) + 1;
        Object.assign(a, f, f.town_id ? { town: { name_en: "Batroun", district_code: "batroun" } } : {});
        return { data: view(a), error: null };
      }
      if (fn === "submit_club_application") {
        const a = mockServer.apps.find((x) => x.id === args.p_id)!;
        if (missing(a).length) return { data: null, error: { message: "incomplete" } };
        Object.assign(a, { status: "submitted", version: (a.version as number) + 1 });
        return { data: view(a), error: null };
      }
      if (fn === "withdraw_club_application") { const a = mockServer.apps.find((x) => x.id === args.p_id)!; Object.assign(a, { status: "withdrawn" }); return { data: view(a), error: null }; }
      return { data: null, error: { message: "unexpected " + fn } };
    },
  },
}));

import { Alert } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import RegisterClub from "../app/register-club";
import ApplicationScreen from "../app/club-applications/[id]";
import { ClubOwnerEntry } from "../components/ClubOwnerEntry";

let qc: QueryClient;
beforeEach(() => { qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }); mockServer.available = true; mockServer.apps = []; mockServer.calls = []; mockNav.push.mockReset(); mockNav.replace.mockReset(); mockNav.params = {}; });
const wrap = (el: React.ReactElement) => <QueryClientProvider client={qc}>{el}</QueryClientProvider>;
const press = async (id: string) => { await fireEvent.press(screen.getByTestId(id)); await act(async () => {}); };

it("the form: fill, Review → one draft with exactly what was typed, then the review screen", async () => {
  await render(wrap(<RegisterClub />));
  expect(await screen.findByTestId("register-club")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel");
  await press("reg-sport-padel");
  await press("reg-gov-north"); await press("reg-district-batroun");
  await screen.findByTestId("reg-town-t-1"); await press("reg-town-t-1");
  await fireEvent.changeText(screen.getByTestId("reg-address"), "Main road");
  await fireEvent.changeText(screen.getByTestId("reg-phone"), "+961 70 123 456");
  await press("reg-role-owner");
  await fireEvent.changeText(screen.getByTestId("reg-ref"), "CR-1");
  await press("reg-declare");
  await press("reg-review");
  const saves = mockServer.calls.filter((c) => c.fn === "save_club_application");
  expect(saves).toHaveLength(1);
  expect(saves[0].args).toMatchObject({ p_id: null, p_version: null, p_fields: { club_name: "Cedar Padel", sports: ["padel"], town_id: "t-1", address: "Main road",
    contact_phone: "+961 70 123 456", applicant_role: "owner", verification_ref: "CR-1", declared: true } });
  expect(typeof saves[0].args.p_request).toBe("string");
  expect(mockNav.replace).toHaveBeenCalledWith("/club-applications/app-1");
});

it("Save draft twice: the second save updates the same draft (id + version), never a second one", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "A");
  await press("reg-save");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "AB");
  await press("reg-save");
  const saves = mockServer.calls.filter((c) => c.fn === "save_club_application").map((c) => [c.args.p_id, c.args.p_version]);
  expect(saves).toEqual([[null, null], ["app-1", 1]]);
  expect(mockServer.apps).toHaveLength(1);
  expect(screen.getByTestId("reg-saved")).toBeTruthy();
});

it("review: an incomplete draft lists what is missing and Send is disabled; complete → Send → In review", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", version: 1, club_name: "Cedar Padel", sports: ["padel"], declared: false, town: null }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByTestId("app-missing")).toBeTruthy();
  expect(screen.getByText(/Still needed: Town, Address, Contact phone, Your role at the club, A registration or licence number, or where MatchSlot can find the club, Your declaration/)).toBeTruthy();
  expect(screen.getByTestId("app-submit").props.accessibilityState.disabled).toBe(true);
  Object.assign(mockServer.apps[0], { town_id: "t-1", town: { name_en: "Batroun" }, address: "Main road", contact_phone: "+96170", applicant_role: "owner", verification_ref: "CR-1", declared: true });
  mockServer.apps[0].version = 2;                       // the server's row changed: the screen reloads it
  await act(async () => { await qc.invalidateQueries(); });
  await waitFor(() => expect(screen.queryByTestId("app-missing")).toBeNull());
  await press("app-submit");
  expect(await screen.findByText("In review")).toBeTruthy();
  expect(screen.queryByTestId("app-edit")).toBeNull();
});

it.each([
  ["changes_requested", "Changes requested", ["app-submit", "app-edit", "app-withdraw"], "Please add the street number."],
  ["rejected", "Not approved", [], "Not a sports club."],
  ["approved", "Approved", ["app-setup"], null],
  ["withdrawn", "Withdrawn", [], null],
])("status %s: says %s, offers only the server-permitted actions, shows MatchSlot's message", async (status, label, actions, note) => {
  mockServer.apps = [{ id: "app-1", status, version: 3, club_name: "Cedar Padel", sports: ["padel"], town_id: "t-1", town: { name_en: "Batroun" }, address: "x",
    contact_phone: "+96170", applicant_role: "owner", verification_ref: "CR", declared: true, review_note: note, club_id: status === "approved" ? "c-1" : null }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText(label)).toBeTruthy();
  for (const id of ["app-submit", "app-edit", "app-withdraw", "app-setup"]) expect(!!screen.queryByTestId(id)).toBe((actions as string[]).includes(id));
  if (note) expect(screen.getByText(note)).toBeTruthy();
  if (status === "approved") { await press("app-setup"); expect(mockNav.push).toHaveBeenCalledWith({ pathname: "/desk", params: { club: "c-1" } }); }
});

it("withdraw asks first; Keep it changes nothing; Withdraw withdraws", async () => {
  mockServer.apps = [{ id: "app-1", status: "submitted", version: 2, club_name: "Cedar Padel", sports: ["padel"], declared: true, town: null }];
  mockNav.params = { id: "app-1" };
  const alert = jest.spyOn(Alert, "alert");
  await render(wrap(<ApplicationScreen />));
  await screen.findByTestId("app-withdraw");
  await press("app-withdraw");
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  expect(buttons.map((b) => b.text)).toEqual(["Keep it", "Withdraw"]);
  expect(mockServer.calls.some((c) => c.fn === "withdraw_club_application")).toBe(false);
  await act(async () => { buttons[1].onPress!(); });
  expect(mockServer.calls.filter((c) => c.fn === "withdraw_club_application")).toHaveLength(1);
  alert.mockRestore();
});

it("Profile: 'Register a club' with no applications; the open one's status otherwise; hidden before 0151", async () => {
  const r = await render(wrap(<ClubOwnerEntry />));
  expect(await screen.findByText("Register a club")).toBeTruthy();
  await press("profile-club-owner");
  expect(mockNav.push).toHaveBeenCalledWith("/register-club");
  await r.unmount();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockServer.apps = [{ id: "app-1", status: "submitted", version: 2, club_name: "Cedar Padel", sports: [], declared: true, town: null }];
  const r2 = await render(wrap(<ClubOwnerEntry />));
  expect(await screen.findByText("Club applications")).toBeTruthy();
  expect(screen.getByText("Cedar Padel: In review")).toBeTruthy();
  await r2.unmount();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockServer.available = false;
  await render(wrap(<ClubOwnerEntry />));
  await act(async () => {});
  expect(screen.queryByTestId("profile-club-owner")).toBeNull();
});

it("before 0151: the form says 'Not available yet' instead of failing", async () => {
  mockServer.available = false;
  await render(wrap(<RegisterClub />));
  expect(await screen.findByText("Not available yet")).toBeTruthy();
});

it("v2: no registration number needed with a public listing; 'authorised by the owner' asks for the owner's name and phone", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  expect(screen.queryByTestId("reg-owner-name")).toBeNull();
  await press("reg-role-manager_authorized");
  await fireEvent.changeText(screen.getByTestId("reg-owner-name"), "Georges Khoury");
  await fireEvent.changeText(screen.getByTestId("reg-owner-phone"), "+961 3 111 222");
  await fireEvent.changeText(screen.getByTestId("reg-public-ref"), "Google Maps: Cedar Padel, Batroun; landline +961 6 740 000");
  await press("reg-save");
  const save = mockServer.calls.find((c) => c.fn === "save_club_application")!;
  expect(save.args.p_fields).toMatchObject({ applicant_role: "manager_authorized", owner_name: "Georges Khoury", owner_phone: "+961 3 111 222",
    public_reference: "Google Maps: Cedar Padel, Batroun; landline +961 6 740 000", kind: "new_club" });
  expect(save.args.p_fields).not.toHaveProperty("verification_ref", "CR-1");
  expect(missing(mockServer.apps[0])).not.toContain("verification");
  expect(missing(mockServer.apps[0])).not.toContain("owner_details");
});

it("cross-device conflict: a save refused as changed elsewhere reloads the server's version into the form and says so; the next save uses it", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel");
  await press("reg-save");                                        // draft v1 made on this phone
  Object.assign(mockServer.apps[0], { club_name: "Cedar Padel Club", address: "Old souk road", version: 2 });   // edited on another device
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel (typed here)");
  await press("reg-save");
  expect(await screen.findByTestId("reg-reloaded")).toBeTruthy();
  expect(screen.getByTestId("reg-name").props.value).toBe("Cedar Padel Club");          // the server's version, not the stale form
  expect(screen.getByTestId("reg-address").props.value).toBe("Old souk road");
  expect(mockServer.apps[0]).toMatchObject({ club_name: "Cedar Padel Club", version: 2 });   // nothing overwritten
  await fireEvent.changeText(screen.getByTestId("reg-phone"), "+961 70 123 456");
  await press("reg-save");
  const saves = mockServer.calls.filter((c) => c.fn === "save_club_application");
  expect(saves.at(-1)!.args).toMatchObject({ p_id: "app-1", p_version: 2, p_fields: { club_name: "Cedar Padel Club", address: "Old souk road", contact_phone: "+961 70 123 456" } });
  expect(mockServer.apps[0].version).toBe(3);
  expect(mockServer.apps).toHaveLength(1);
});

it("claim: 'My club is already on MatchSlot' searches active clubs and saves a claim for the chosen one", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-claim");
  await fireEvent.changeText(screen.getByTestId("reg-claim-search"), "Ced");
  await screen.findByTestId("reg-claim-club-9");
  await press("reg-claim-club-9");
  expect(screen.getByTestId("reg-claim-current")).toBeTruthy();
  expect(screen.getByTestId("reg-name").props.value).toBe("Cedars Padel");
  await press("reg-save");
  expect(mockServer.calls.find((c) => c.fn === "save_club_application")!.args.p_fields).toMatchObject({ kind: "claim_existing", target_club_id: "club-9" });
  expect(screen.queryByTestId("reg-claim")).toBeNull();          // kind is fixed once saved
});
