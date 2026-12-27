/**
 * The registration screens against a fake server that answers like Main's 0150 (#511): steps 1–3, revision-checked
 * submit, withdraw, claimable_clubs, missing as a comma list. The real 0150 is proven in localdb0150App and
 * localdb0150Review. Form → draft → review → send; statuses; approved → that club in club mode; withdraw; Profile's
 * entry; "not available yet" before 0150.
 */
type App = Record<string, unknown>;
const mockServer = { available: true, apps: [] as App[], calls: [] as { fn: string; args: Record<string, unknown> }[], staleSave: false };
const mockNav = { push: jest.fn(), replace: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockNav.push(...a), replace: (...a: unknown[]) => mockNav.replace(...a) },
  useLocalSearchParams: () => mockNav.params, usePathname: () => "/register-club" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-1" } } }) }));
jest.mock("../lib/accountKey", () => ({ useAccountKey: () => "u-1" }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useCourtSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useLessonSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useGameSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }] }));
jest.mock("../lib/clubDirectory", () => ({ useAreaList: () => ({ data: [{ code: "north", name_en: "North", districts: [{ code: "batroun", name_en: "Batroun" }] }], isError: false }) }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}) }));
jest.mock("../components/MapPointPicker", () => ({ MapPointPicker: () => null }));
// 0150's club_application_missing, for the fields this fake keeps (0154: verification optional when mockServer.s10)
const missing = (a: App) => [
  ...(a.kind === "claim" ? [] : [!a.club_name && "club_name", !(a.sports as string[] | undefined)?.length && "sports", !a.address && !a.town_id && "address", !a.phone && "phone"]),
  !a.applicant_name && "applicant_name", !a.applicant_phone && "applicant_phone", !a.relationship && "relationship", !a.verification_method && "verification_method", !a.evidence && "evidence", !a.declaration_at && "declaration",
].filter(Boolean).join(", ") || null;
const STEP: Record<number, string[]> = { 1: ["kind", "club_name", "sports", "description"], 2: ["town_id", "address", "lat", "lng", "phone", "email", "website", "social"],
  3: ["applicant_name", "applicant_phone", "relationship", "verification_method", "evidence"] };
const full = (a: App) => ({ ...a, missing: missing(a) });
jest.mock("../lib/supabase", () => ({
  supabase: {
    from: (t: string) => t === "towns"
      ? { select: () => ({ eq: () => ({ order: async () => ({ data: [{ id: "t-1", name_en: "Batroun" }], error: null }) }), in: async () => ({ data: [{ id: "t-1", name_en: "Batroun" }], error: null }) }) }
      : { select: () => ({}) },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      mockServer.calls.push({ fn, args });
      if (!mockServer.available) return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } };
      if (fn === "my_club_applications") return { data: mockServer.apps.map((a) => ({ id: a.id, status: a.status })), error: null };
      if (fn === "my_club_application") return { data: full(mockServer.apps.find((x) => x.id === args.p_id)!), error: null };
      if (fn === "claimable_clubs") return { data: [{ slug: "cedars-padel", name: "Cedars Padel", town: "Batroun" }, { slug: "other", name: "Other Club", town: null }], error: null };
      if (fn === "club_application_save") {
        const d = args.p_data as App;
        let a = mockServer.apps.find((x) => x.id === args.p_id);
        if (a && mockServer.staleSave && d.revision !== undefined && d.revision !== a.revision) return { data: null, error: { message: "stale_revision" } };
        if (!a) { a = { id: "app-1", status: "draft", revision: 0, kind: "new_club", sports: [], verification_code: "AB12CD34", created_at: "2026-12-16T10:00:00Z" }; mockServer.apps.unshift(a); }
        for (const k of STEP[args.p_step as number]) if (k in d) a[k] = d[k] === "" ? null : d[k];
        // Main's 0150: given with step 3 only; with Aux's proposal, a step-1 or step-2 save clears it (details changed)
        a.declaration_at = args.p_step === 3 && d.declaration === true ? "2026-12-16T10:00:00Z" : null;
        if (d.target_club_slug) Object.assign(a, { target_club_slug: d.target_club_slug, club_name: "Cedars Padel" });
        if (mockServer.staleSave) a.revision = (a.revision as number) + 1;   // the edit revision Main is asked to add
        return { data: { id: a.id, status: a.status, revision: a.revision, missing: missing(a) }, error: null };
      }
      if (fn === "club_application_submit") {
        const a = mockServer.apps.find((x) => x.id === args.p_id)!;
        if (a.revision !== args.p_revision) return { data: null, error: { message: "stale_revision" } };
        if (missing(a)) return { data: null, error: { message: "application_incomplete" } };
        Object.assign(a, { status: "submitted", revision: (a.revision as number) + 1 });
        return { data: { status: "submitted", revision: a.revision, replayed: false }, error: null };
      }
      if (fn === "club_application_withdraw") { Object.assign(mockServer.apps.find((x) => x.id === args.p_id)!, { status: "withdrawn" }); return { data: "withdrawn", error: null }; }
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
beforeEach(() => { qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }); mockServer.available = true; mockServer.apps = []; mockServer.calls = []; mockServer.staleSave = false; mockNav.push.mockReset(); mockNav.replace.mockReset(); mockNav.params = {}; });
const wrap = (el: React.ReactElement) => <QueryClientProvider client={qc}>{el}</QueryClientProvider>;
const press = async (id: string) => { await fireEvent.press(screen.getByTestId(id)); await act(async () => {}); };
const saves = () => mockServer.calls.filter((c) => c.fn === "club_application_save").map((c) => c.args);
const COMPLETE = { kind: "new_club", club_name: "Cedar Padel", sports: ["padel"], town_id: "t-1", address: "Main road", phone: "+96170123456",
  applicant_name: "Rami", applicant_phone: "+9613222333", relationship: "owner", verification_method: "club_phone_callback", evidence: "Google Maps listing", declaration_at: "2026-12-16T09:00:00Z" };

it("the form: fill, Review → the three 0150 steps with exactly what was typed (request id on the first), then the review screen", async () => {
  await render(wrap(<RegisterClub />));
  expect(await screen.findByTestId("register-club")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel");
  await press("reg-sport-padel");
  await press("reg-gov-north"); await press("reg-district-batroun");
  await screen.findByTestId("reg-town-t-1"); await press("reg-town-t-1");
  await fireEvent.changeText(screen.getByTestId("reg-address"), "Main road");
  await fireEvent.changeText(screen.getByTestId("reg-phone"), "+961 70 123 456");
  await fireEvent.changeText(screen.getByTestId("reg-applicant-name"), "Rami Haddad");
  await fireEvent.changeText(screen.getByTestId("reg-applicant-phone"), "+961 3 222 333");
  await press("reg-role-owner");
  await press("reg-method-club_phone_callback");
  await fireEvent.changeText(screen.getByTestId("reg-evidence"), "Google Maps: Cedar Padel, +961 6 740 000");
  expect(screen.getByTestId("reg-declaration").props.accessibilityState).toMatchObject({ checked: false });
  await press("reg-declaration");
  expect(screen.getByTestId("reg-declaration").props.accessibilityState).toMatchObject({ checked: true });
  await press("reg-review");
  const s = saves();
  expect(s.map((x) => [x.p_id, x.p_step])).toEqual([[null, 1], ["app-1", 2], ["app-1", 3]]);
  expect(s[0].p_data).toMatchObject({ kind: "new_club", club_name: "Cedar Padel", sports: ["padel"] });
  expect(typeof (s[0].p_data as App).request_id).toBe("string");
  expect(s[1].p_data).toMatchObject({ town_id: "t-1", address: "Main road", phone: "+961 70 123 456" });
  expect(s[2].p_data).toMatchObject({ applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship: "owner",
    verification_method: "club_phone_callback", evidence: "Google Maps: Cedar Padel, +961 6 740 000", declaration: true });
  expect(mockServer.apps[0].declaration_at).toBeTruthy();
  expect(mockNav.replace).toHaveBeenCalledWith("/club-applications/app-1");
});

it("Save draft twice: the second save continues the same draft, never a second one", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "A");
  await press("reg-save");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "AB");
  await press("reg-save");
  expect(saves().filter((x) => x.p_step === 1).map((x) => x.p_id)).toEqual([null, "app-1"]);
  expect(mockServer.apps).toHaveLength(1);
  expect(mockServer.apps[0].club_name).toBe("AB");
  expect(screen.getByTestId("reg-saved")).toBeTruthy();
});

it("authorised manager: the screen says MatchSlot confirms with the owner; the page-code method shows the code to post", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", revision: 0, ...COMPLETE, relationship: "authorized_manager", verification_method: "official_page_code",
    evidence: "https://instagram.com/cedarpadel", verification_code: "AB12CD34", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  const r = await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  expect(screen.getByText("MatchSlot confirms with the owner directly before giving access. The owner becomes the club's owner; you join as its manager.")).toBeTruthy();
  await r.unmount();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText("Your code: AB12CD34")).toBeTruthy();
});

it("cross-device: a save refused as stale (once 0150 checks the edit revision) reloads the server's version and says so", async () => {
  mockServer.staleSave = true;
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel");
  await press("reg-save");                                            // draft made here (revision 3 after three steps)
  Object.assign(mockServer.apps[0], { club_name: "Cedar Padel Club", address: "Old souk road", revision: 9 });   // another device saved
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel (typed here)");
  await press("reg-save");
  expect(await screen.findByTestId("reg-reloaded")).toBeTruthy();
  expect(screen.getByTestId("reg-name").props.value).toBe("Cedar Padel Club");
  expect(screen.getByTestId("reg-address").props.value).toBe("Old souk road");
  expect(mockServer.apps[0]).toMatchObject({ club_name: "Cedar Padel Club", revision: 9 });   // nothing overwritten
  await press("reg-save");
  expect(saves().at(-3)!.p_data).toMatchObject({ club_name: "Cedar Padel Club", revision: 9 });
});

it("claim: searches the claimable clubs, saves a claim by slug; the kind is fixed once saved", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-claim");
  expect(screen.queryByTestId("reg-name")).toBeNull();
  await fireEvent.changeText(screen.getByTestId("reg-claim-search"), "ced");
  await screen.findByTestId("reg-claim-cedars-padel");
  expect(screen.queryByTestId("reg-claim-other")).toBeNull();
  await press("reg-claim-cedars-padel");
  await press("reg-save");
  expect(saves()[0].p_data).toMatchObject({ kind: "claim", target_club_slug: "cedars-padel" });
  expect(screen.queryByTestId("reg-claim")).toBeNull();
});

it("review: an incomplete draft lists what is missing and Send is disabled; complete → Send (with its revision) → In review", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", revision: 0, kind: "new_club", club_name: "Cedar Padel", sports: ["padel"], created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByTestId("app-missing")).toBeTruthy();
  expect(screen.getByText(/Still needed: Town or address, Club phone, Your name, Your phone, Your role at the club, How MatchSlot can confirm the club, The details for that check/)).toBeTruthy();
  expect(screen.getByTestId("app-submit").props.accessibilityState.disabled).toBe(true);
  Object.assign(mockServer.apps[0], COMPLETE);
  await act(async () => { await qc.invalidateQueries(); });
  await waitFor(() => expect(screen.queryByTestId("app-missing")).toBeNull());
  await press("app-submit");
  expect(mockServer.calls.find((c) => c.fn === "club_application_submit")!.args).toEqual({ p_id: "app-1", p_revision: 0 });
  expect(await screen.findByText("In review")).toBeTruthy();
  expect(screen.queryByTestId("app-edit")).toBeNull();
});

it.each([
  ["changes_requested", "Changes requested", ["app-submit", "app-edit", "app-withdraw"], "Please add the street number."],
  ["rejected", "Not approved", [], "Not a sports club."],
  ["approved", "Approved", ["app-setup"], "Called the club; the owner confirmed."],
  ["withdrawn", "Withdrawn", [], null],
])("status %s: says %s, offers only the server-permitted actions, shows MatchSlot's message", async (status, label, actions, note) => {
  mockServer.apps = [{ id: "app-1", status, revision: 3, ...COMPLETE, decision_reason: note, club_slug: status === "approved" ? "cedar-padel" : null, created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText(label)).toBeTruthy();
  for (const id of ["app-submit", "app-edit", "app-withdraw", "app-setup"]) expect(!!screen.queryByTestId(id)).toBe((actions as string[]).includes(id));
  if (note) expect(screen.getByText(note)).toBeTruthy();
  if (status === "approved") { await press("app-setup"); expect(mockNav.push).toHaveBeenCalledWith({ pathname: "/desk", params: { club: "cedar-padel" } }); }
});

it("withdraw asks first; Keep it changes nothing; Withdraw withdraws", async () => {
  mockServer.apps = [{ id: "app-1", status: "submitted", revision: 1, ...COMPLETE, created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  const alert = jest.spyOn(Alert, "alert");
  await render(wrap(<ApplicationScreen />));
  await screen.findByTestId("app-withdraw");
  await press("app-withdraw");
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  expect(buttons.map((b) => b.text)).toEqual(["Keep it", "Withdraw"]);
  expect(mockServer.calls.some((c) => c.fn === "club_application_withdraw")).toBe(false);
  await act(async () => { buttons[1].onPress!(); });
  expect(mockServer.calls.filter((c) => c.fn === "club_application_withdraw")).toHaveLength(1);
  alert.mockRestore();
});

it("Profile: 'Register a club' with no applications; the open one's status otherwise; hidden before 0150", async () => {
  const r = await render(wrap(<ClubOwnerEntry />));
  expect(await screen.findByText("Register a club")).toBeTruthy();
  await press("profile-club-owner");
  expect(mockNav.push).toHaveBeenCalledWith("/register-club");
  await r.unmount();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockServer.apps = [{ id: "app-1", status: "submitted", revision: 1, ...COMPLETE, created_at: "2026-12-16T10:00:00Z" }];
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

it("before 0150: the form says 'Not available yet' instead of failing", async () => {
  mockServer.available = false;
  await render(wrap(<RegisterClub />));
  expect(await screen.findByText("Not available yet")).toBeTruthy();
});

it("review 16 Dec: an approved authorised manager is told the verified owner is the owner and they are its manager", async () => {
  mockServer.apps = [{ id: "app-1", status: "approved", revision: 3, ...COMPLETE, relationship: "authorized_manager", decision_reason: "Owner confirmed by phone.", club_slug: "cedar-padel", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText(/The owner MatchSlot verified owns the club, and you are its manager: you can set it up, and the owner publishes it\./)).toBeTruthy();
  expect(screen.queryByText(/you are its owner/)).toBeNull();
});

it("an approved owner keeps the owner wording", async () => {
  mockServer.apps = [{ id: "app-1", status: "approved", revision: 3, ...COMPLETE, club_slug: "cedar-padel", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText("Your club is created and you are its owner. Set it up, then publish it.")).toBeTruthy();
});

it("Paul 16 Dec: the declaration is required; editing any detail after it unticks it, and an unticked one is sent as not given", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", revision: 3, verification_code: "AB12CD34", created_at: "2026-12-16T10:00:00Z", ...COMPLETE }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<RegisterClub />));
  const box = () => screen.getByTestId("reg-declaration").props.accessibilityState.checked;
  await screen.findByTestId("register-club");
  await waitFor(() => expect(box()).toBe(true));                             // declared earlier, nothing changed
  expect(screen.getByText(/authorised to act on behalf of this club/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("reg-address"), "Another road");
  expect(box()).toBe(false);                                                 // a detail changed: confirm again
  await press("reg-save");
  expect(saves().at(-1)).toMatchObject({ p_step: 3, p_data: expect.objectContaining({ declaration: false }) });
  expect(mockServer.apps[0].declaration_at).toBeNull();
  await press("reg-declaration");
  await press("reg-role-co_owner");                                          // any field, step 3 included
  expect(box()).toBe(false);
  await press("reg-declaration");
  await press("reg-review");
  expect(saves().at(-1)).toMatchObject({ p_step: 3, p_data: expect.objectContaining({ declaration: true, relationship: "co_owner" }) });
});

it("review: a draft without the declaration lists it as still needed, and Send stays disabled", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", revision: 3, verification_code: "AB12CD34", created_at: "2026-12-16T10:00:00Z", ...COMPLETE, declaration_at: null }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByText(/Still needed: Your declaration\./)).toBeTruthy();
  expect(screen.getByLabelText("Declaration: Not given yet")).toBeTruthy();
});


// ---- 17 Dec acceptance (Main's 0154: verification optional; a missing town is written in the address) ----
const fillBasics = async () => {
  await fireEvent.changeText(screen.getByTestId("reg-name"), "Cedar Padel");
  await press("reg-sport-padel");
  await fireEvent.changeText(screen.getByTestId("reg-phone"), "+961 70 123 456");
  await fireEvent.changeText(screen.getByTestId("reg-applicant-name"), "Rami Haddad");
  await fireEvent.changeText(screen.getByTestId("reg-applicant-phone"), "+961 3 222 333");
  await press("reg-role-owner");
  await press("reg-declaration");
};

it("17 Dec: a town from the list makes the address optional ('the town is enough'); no verification details needed", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  expect(screen.getByLabelText("Street address")).toBeTruthy();
  expect(screen.getByText("Choose the town above, or write the address here")).toBeTruthy();
  await press("reg-gov-north"); await press("reg-district-batroun");
  await screen.findByTestId("reg-town-t-1"); await press("reg-town-t-1");
  expect(screen.getByTestId("reg-town-current")).toBeTruthy();
  expect(screen.getByText("Street address (optional: the town is enough)")).toBeTruthy();
  expect(screen.getByText("How MatchSlot can verify (optional)")).toBeTruthy();
  await fillBasics();
  await press("reg-review");
  const s = saves();
  expect(s[1].p_data).toMatchObject({ town_id: "t-1", address: "", phone: "+961 70 123 456" });
  expect(Object.keys(s[1].p_data as App)).not.toContain("town_other");
  expect(s[2].p_data).toMatchObject({ verification_method: "", evidence: "", declaration: true });
});

it("17 Dec: 'My town isn't listed' → the address names the town ('Town and street'), town_id empty; back to the list", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-gov-north"); await press("reg-district-batroun");
  await press("reg-town-missing");
  expect(screen.getAllByText("Town and street").length).toBeGreaterThan(0);
  expect(screen.getByText("Write the town's name (and the street, if you like). MatchSlot adds the town to the list.")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("reg-address"), "Tourza, main road");
  await fillBasics();
  await press("reg-save");
  expect(saves()[1].p_data).toMatchObject({ town_id: "", address: "Tourza, main road" });
  await press("reg-town-list");
  expect(screen.getByTestId("reg-gov-north")).toBeTruthy();
  expect(screen.getByLabelText("Street address")).toBeTruthy();
});
it("17 Dec: each step of the town choice can go back (district → governorate)", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-gov-north");
  expect(screen.getByTestId("reg-district-batroun")).toBeTruthy();
  await press("reg-area-back");
  expect(screen.getByTestId("reg-gov-north")).toBeTruthy();
  await press("reg-gov-north"); await press("reg-district-batroun");
  await screen.findByTestId("reg-town-t-1");
  await press("reg-area-back");
  expect(screen.getByTestId("reg-district-batroun")).toBeTruthy();
  expect(screen.getByTestId("reg-town-missing")).toBeTruthy();   // the fallback is offered at every step
});

it("17 Dec: a chosen verification method can be cleared again (tap it twice), with its details", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-method-registration_number");
  await fireEvent.changeText(screen.getByTestId("reg-evidence"), "CR 12345");
  await press("reg-method-registration_number");
  expect(screen.queryByTestId("reg-evidence")).toBeNull();
  await fillBasics();
  await press("reg-save");
  expect(saves()[2].p_data).toMatchObject({ verification_method: "", evidence: "" });
});

it("17 Dec: on the review screen the verification rows are optional (0154)", async () => {
  mockServer.apps = [{ id: "app-1", status: "draft", revision: 1, ...COMPLETE, verification_method: null, evidence: null, created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByLabelText("How to confirm: not given")).toBeTruthy();
  expect(screen.getByLabelText("Details: not given")).toBeTruthy();
  mockNav.params = {};
});

it("17 Dec: Profile names a recent approval and points to the club workspace", async () => {
  mockServer.apps = [{ id: "app-1", status: "approved", revision: 2, ...COMPLETE, decided_at: new Date().toISOString(), club_slug: "cedar-padel", created_at: "2026-12-16T10:00:00Z" }];
  await render(wrap(<ClubOwnerEntry />));
  expect(await screen.findByText("Cedar Padel is approved. Open it from your club workspace.")).toBeTruthy();
});

it("17 Dec: from a Bell notice (by the application's id): approved → that club's workspace; changes requested → stays on the application", async () => {
  mockServer.apps = [{ id: "app-1", status: "approved", revision: 2, ...COMPLETE, decided_at: "2026-12-17T12:00:00Z", club_slug: "cedar-padel", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1", from: "notice" };
  const r = await render(wrap(<ApplicationScreen />));
  await waitFor(() => expect(mockNav.replace).toHaveBeenCalledWith({ pathname: "/desk", params: { club: "cedar-padel" } }));
  await r.unmount(); mockNav.replace.mockReset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockServer.apps = [{ id: "app-2", status: "changes_requested", revision: 2, ...COMPLETE, decided_at: "2026-12-17T12:00:00Z", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-2", from: "notice" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByTestId("app-edit")).toBeTruthy();
  expect(mockNav.replace).not.toHaveBeenCalled();
  mockNav.params = {};
});

it("17 Dec: an approved application opened normally (not from a notice) stays on the application", async () => {
  mockServer.apps = [{ id: "app-1", status: "approved", revision: 2, ...COMPLETE, decided_at: "2026-12-17T12:00:00Z", club_slug: "cedar-padel", created_at: "2026-12-16T10:00:00Z" }];
  mockNav.params = { id: "app-1" };
  await render(wrap(<ApplicationScreen />));
  expect(await screen.findByTestId("app-setup")).toBeTruthy();
  expect(mockNav.replace).not.toHaveBeenCalled();
  mockNav.params = {};
});

it("17 Dec (0154: every locality, up to ~260 per district): the town list can be searched, English or Arabic, accents ignored", () => {
  const { matchTowns } = jest.requireActual("../lib/clubApplications") as typeof import("../lib/clubApplications");
  const towns = [{ id: "1", name_en: "Bcharré", name_ar: "بشري" }, { id: "2", name_en: "Tourza", name_ar: "طورزا" }, { id: "3", name_en: "Hadath el Jebbeh", name_ar: null }];
  expect(matchTowns(towns, "").map((t) => t.id)).toEqual(["1", "2", "3"]);
  expect(matchTowns(towns, "bcharre").map((t) => t.id)).toEqual(["1"]);
  expect(matchTowns(towns, "  TOUR ").map((t) => t.id)).toEqual(["2"]);
  expect(matchTowns(towns, "طورزا").map((t) => t.id)).toEqual(["2"]);
  expect(matchTowns(towns, "zzz")).toEqual([]);
});

it("17 Dec: the town search narrows the chips; no match says so and offers the fallback", async () => {
  await render(wrap(<RegisterClub />));
  await screen.findByTestId("register-club");
  await press("reg-gov-north"); await press("reg-district-batroun");
  await screen.findByTestId("reg-town-t-1");
  await fireEvent.changeText(screen.getByTestId("reg-town-search"), "bat");
  expect(screen.getByTestId("reg-town-t-1")).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId("reg-town-search"), "zzz");
  expect(screen.queryByTestId("reg-town-t-1")).toBeNull();
  expect(screen.getByTestId("reg-towns-nomatch")).toBeTruthy();
  expect(screen.getByTestId("reg-town-missing")).toBeTruthy();
});
