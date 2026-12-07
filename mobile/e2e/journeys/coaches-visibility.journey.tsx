/**
 * Coach discovery: who may appear (§6, 7 Dec). Only a coach who is active AND approved by at least one club is listed,
 * and only at the clubs that approved them; a pending, declined or removed link, or an inactive coach, never shows —
 * not in the list, not on a direct link. Contact is WhatsApp only, and only from a valid number. REAL screens, REAL
 * local database (coaches_directory, coach_card). Own coaches, created here; the C-1/C-2 coaches are untouched.
 */
import { screen, waitFor } from "@testing-library/react-native";
import { F, net, serviceInsert, serviceUpdate, show, texts } from "./fixtures";
import { signIn, supabase } from "./localSupabase";
import Coaches from "../../app/coaches/index";
import Coach from "../../app/coaches/[id]";

const AV = "c7000000-0000-4000-8000-0000000000c7";
const K = (n: number) => `c0ac0000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const P = (n: 7 | 8 | 9) => `a${n}000000-0000-4000-8000-0000000000a${n}`;

beforeAll(async () => {
  await serviceInsert("coaches", [
    { id: K(11), profile_id: P(7), sports: ["tennis"], price_usd: 35, bio: "Synthetic listed tennis coach", levels: ["beginner"], whatsapp: "12", active: true },        // listed, number invalid
    { id: K(12), profile_id: P(8), sports: ["padel"], price_usd: 30, bio: "Synthetic declined coach", levels: ["beginner"], whatsapp: "+96170000012", active: true },  // declined only
    { id: K(13), profile_id: P(9), sports: ["padel"], price_usd: 30, bio: "Synthetic inactive coach", levels: ["beginner"], whatsapp: "+96170000013", active: false }, // approved but inactive
  ]);
  await serviceInsert("coach_clubs", [
    { coach_id: K(11), club_id: AV, status: "approved" },
    { coach_id: K(12), club_id: F.club, status: "declined" },
    { coach_id: K(12), club_id: AV, status: "removed" },
    { coach_id: K(13), club_id: AV, status: "approved" },
  ]);
});
beforeEach(() => net.online());
afterEach(() => signIn(null));

test("C-3 the list: the approved coaches only; never a declined, removed, pending or inactive one", async () => {
  signIn(F.B);
  await show(<Coaches />, {});
  await waitFor(() => expect(texts().join(" ")).toMatch(/Synthetic Coach Sam/), { timeout: 15000 });
  const t = texts().join(" ");
  expect(t).toMatch(/Synthetic Avail a7/);                 // K11, approved at the availability club
  expect(t).not.toMatch(/Synthetic Avail a8/);             // K12: declined at one club, removed at the other
  expect(t).not.toMatch(/Synthetic Avail a9/);             // K13: approved but inactive
});

test("C-4 a direct link to a coach who is not listed (declined, removed, inactive, pending) shows 'Coach not found' and nothing of theirs", async () => {
  signIn(F.B);
  for (const id of [K(12), K(13), "c0ac0000-0000-4000-8000-0000000000c2"]) {
    const r = await show(<Coach />, { id });
    await waitFor(() => expect(texts().join(" ")).toMatch(/Coach not found/), { timeout: 15000 });
    expect(texts().join(" ")).not.toMatch(/Synthetic (declined|inactive)|Pending coach/);
    expect(screen.queryByTestId("coach-whatsapp")).toBeNull();
    await r.unmount();
  }
});

test("C-5 a club's coaches (from its Info tab): only that club's approved coaches; a club with none says so", async () => {
  signIn(F.B);
  const a = await show(<Coaches />, { club: AV });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Synthetic Avail a7/), { timeout: 15000 });
  expect(texts().join(" ")).not.toMatch(/Synthetic Coach Sam/);
  await a.unmount();
  await show(<Coaches />, { club: "ce000000-0000-4000-8000-0000000000ce" });   // a club with no coach (not in this seed: unknown is the same answer)
  await waitFor(() => expect(texts().join(" ")).toMatch(/No coaches listed yet/), { timeout: 15000 });
});

test("C-6 contact: a valid number gives 'Message on WhatsApp'; an invalid one says there is no number, never a broken link", async () => {
  signIn(F.B);
  const a = await show(<Coach />, { id: K(11) });
  await waitFor(() => expect(screen.getByTestId("coach-page")).toBeTruthy(), { timeout: 15000 });
  await waitFor(() => expect(screen.getByTestId("coach-no-number")).toBeTruthy(), { timeout: 15000 });
  expect(screen.queryByTestId("coach-whatsapp")).toBeNull();
  await a.unmount();
  await show(<Coach />, { id: "c0ac0000-0000-4000-8000-0000000000c1" });
  await waitFor(() => expect(screen.getByTestId("coach-whatsapp")).toBeTruthy(), { timeout: 15000 });
});

test("C-7 sport chips come from the listed coaches only: an unlisted coach's sport (declined, removed, inactive) never offers a chip", async () => {
  await serviceUpdate("coaches", `id=in.(${K(12)},${K(13)})`, { sports: ["squash"] });   // only the unlisted coaches teach squash
  signIn(F.B);
  const { data, error } = await supabase.rpc("coaches_directory");
  expect(error).toBeNull();
  const listed = new Set((data as { sports: string[] }[]).flatMap((r) => r.sports));
  expect(listed.has("squash")).toBe(false);
  await show(<Coaches />, {});
  await waitFor(() => expect(texts().join(" ")).toMatch(/Synthetic Coach Sam/), { timeout: 15000 });
  expect(screen.queryByTestId("coach-sport-squash")).toBeNull();
  if (listed.size > 1) for (const s of listed) expect(screen.getByTestId(`coach-sport-${s}`)).toBeTruthy();
  else expect(screen.queryByTestId("coach-sport-chips")).toBeNull();
});
