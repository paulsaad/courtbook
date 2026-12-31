/**
 * Coach listing after Main's #461 (C-1, C-3), seen through the app's REAL coach screens on the REAL local database:
 *  - a suspended coach and a closing coach disappear from the list and from a direct link; lifting the suspension
 *    brings the coach back;
 *  - an admin block holds: the coach cannot undo it by writing their own row; the admin's unblock restores the listing.
 * Own coaches and accounts (e2e-only ids), at the availability club; nothing else is touched.
 */
import { waitFor } from "@testing-library/react-native";
import { signIn, supabase } from "./localSupabase";
import { localSql, net, serviceInsert, show, texts } from "./fixtures";
import Coaches from "../../app/coaches/index";
import Coach from "../../app/coaches/[id]";

const AV = "c7000000-0000-4000-8000-0000000000c7";
const PLAYER = "b0000000-0000-4000-8000-00000000000b";
const ADMIN = "ad000000-0000-4000-8000-0000000000ad";
const U = (n: number) => `e9${n}00000-0000-4000-8000-0000000000e9`;      // coaches' accounts
const K = (n: number) => `c0ac0000-0000-4000-8000-0000000000${n}`;       // coach rows 31..33

beforeAll(async () => {
  localSql(`insert into auth.users (id, phone) values ('${U(1)}','+96171009101'),('${U(2)}','+96171009102'),('${U(3)}','+96171009103'),('${ADMIN}','+96171009100') on conflict do nothing;
    update profiles set name = 'Barred ' || substr(id::text, 3, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id in ('${U(1)}','${U(2)}','${U(3)}');
    update profiles set name = 'Journey Admin', roles = array['admin']::app_role[], rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '${ADMIN}';`);
  await serviceInsert("coaches", [1, 2, 3].map((n) => ({ id: K(30 + n), profile_id: U(n), sports: ["padel"], price_usd: 30, bio: `Barred coach ${n}`, levels: ["beginner"], whatsapp: `+9617000093${n}`, active: true })));
  await serviceInsert("coach_clubs", [1, 2, 3].map((n) => ({ coach_id: K(30 + n), club_id: AV, status: "approved" })));
});
beforeEach(() => net.online());
afterEach(() => signIn(null));

const listed = async () => {
  signIn(PLAYER);
  const r = await show(<Coaches />, {});
  await waitFor(() => expect(texts().join(" ")).toMatch(/Synthetic Coach Sam/), { timeout: 15000 });
  const t = texts().join(" ");
  await r.unmount();
  return t;
};
const card = async (id: string) => {
  signIn(PLAYER);
  const r = await show(<Coach />, { id });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Coach not found|Barred coach/), { timeout: 15000 });
  const t = texts().join(" ");
  await r.unmount();
  return t;
};

test("CB-1 all three listed before anything happens", async () => {
  const t = await listed();
  for (const n of [1, 2, 3]) expect(t).toMatch(new RegExp(`Barred ${n}`));
});

test("CB-2 suspended coach: gone from the list and a direct link; lifting the suspension brings them back", async () => {
  localSql(`insert into account_suspensions (profile_id, reason, suspended_by) values ('${U(1)}', 'journey', '${ADMIN}')`);
  expect(await listed()).not.toMatch(/Barred 1/);
  expect(await card(K(31))).toMatch(/Coach not found/);
  localSql(`delete from account_suspensions where profile_id = '${U(1)}'`);
  expect(await listed()).toMatch(/Barred 1/);
  expect(await card(K(31))).toMatch(/Barred coach 1/);
});

test("CB-3 closing coach: gone from the list and a direct link", async () => {
  localSql(`insert into account_deletions (subject_id, requested_via, status, closing_at) values ('${U(2)}', 'app', 'closing', now())`);
  expect(await listed()).not.toMatch(/Barred 2/);
  expect(await card(K(32))).toMatch(/Coach not found/);
});

test("CB-4 admin block holds: the coach cannot undo it; the admin's unblock restores the listing", async () => {
  signIn(ADMIN);
  const b = await supabase.rpc("admin_block_coach", { p_profile: U(3), p_reason: "journey check" });
  expect(b.error).toBeNull();
  expect(await listed()).not.toMatch(/Barred 3/);
  signIn(U(3));                                                            // the coach tries every way back
  const own = await supabase.from("coaches").update({ blocked_at: null, blocked_by: null, block_reason: null, active: true }).eq("profile_id", U(3));
  expect(own.error).not.toBeNull();
  expect(await listed()).not.toMatch(/Barred 3/);
  signIn(ADMIN);
  const u = await supabase.rpc("admin_unblock_coach", { p_profile: U(3), p_reason: "journey check" });
  expect(u.error).toBeNull();
  expect(await listed()).toMatch(/Barred 3/);
});
