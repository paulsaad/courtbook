/**
 * Profile-photo lifecycle on the REAL local database (P1, 7 Dec evening): what the app reads at each state, for the
 * owner, a co-player in a game (who may see it) and an outsider (who may not), through the app's own reads
 * (lib/playerPhoto.ts fetchMyPhoto; player_photo and match_photo_versions as its hooks call them). The SERVER side of
 * each transition (screened and published, declined, replaced) is written by the test as the review path would leave
 * it: that path calls an image-screening service that local tooling never calls. Removal is the player's own
 * remove_player_photo. Subject: E5, in its own game with E6; D is outside it. Restored at the end.
 * Profile photos stay switched off for players until Paul activates them; this proves the app's reading of each state.
 */
import { signIn, supabase } from "./localSupabase";
import { F, localSql } from "./fixtures";
import { byteaToBase64, fetchMyPhoto } from "../../lib/playerPhoto";

// its own game and people (no other journey's state can change who sees whom): E6 organises, E5 (the subject) plays;
// D is outside it
const GAME = "90000000-0000-4000-8000-0000000000e5";
const E5 = "e5000000-0000-4000-8000-0000000000e5", E6 = "e6000000-0000-4000-8000-0000000000e6";
const V1 = "\\x524946464c000000574542505650382040000000b003009d012a400040003eb55aa94fa72523a2220800e016896900d2ac0616575800af10b72000feeb328ffdcdf647e8aba88aee32319cae8dba89a200000000";
const V2 = "\\x5249464654000000574542505650382048000000f003009d012a400040003eb55aa94fa72523a2220800e016896900d0fa800010375350057885b90000feed072ffabb13e13f41fe2177b0eb008ae1b3f76f79e2f18bf61000000000";
const C = E5;

/** What `viewer` sees of C: the version in the game's list, and the image player_photo gives (as base64), or null. */
async function seenBy(viewer: string) {
  signIn(viewer);
  const v = await supabase.rpc("match_photo_versions", { p_match: GAME });
  const versions = (v.data ?? []) as { profile_id: string; version: number }[];
  const p = await supabase.rpc("player_photo", { p_subject: C });
  const row = ((p.data ?? []) as { image: string; version: number }[])[0];
  return { version: versions.find((x) => x.profile_id === C)?.version ?? null, image: row ? { version: row.version, ok: byteaToBase64(row.image) !== null } : null };
}
const mine = async () => { signIn(C); return fetchMyPhoto(); };
const clear = async () => {
  localSql(`delete from player_photo_pending where profile_id = '${C}'; delete from player_photos where profile_id = '${C}'; delete from player_photo_declined where profile_id = '${C}'`);
};
const put = (table: string, version: number, image?: string) =>
  localSql(image ? `insert into ${table} (profile_id, image, width, height, version) values ('${C}', '${image}', 64, 64, ${version})`
                 : `insert into ${table} (profile_id, version) values ('${C}', ${version})`);
beforeAll(async () => {
  await clear();
  localSql(`insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, join_mode, note)
    values ('${GAME}', '${F.club}', 'padel', '${E6}', (current_date + 10 + time '18:00') at time zone 'Asia/Beirut', (current_date + 10 + time '19:30') at time zone 'Asia/Beirut', 2, 'open', 'Photo lifecycle game')
    on conflict (id) do nothing;
    insert into match_players (match_id, profile_id, status) values ('${GAME}', '${E5}', 'accepted') on conflict do nothing`);
});
afterAll(async () => { await clear(); signIn(null); });

test("PH-1 no photo: the owner reads 'none'; others see no version and no image", async () => {
  expect(await mine()).toMatchObject({ state: "none", approved: null, pending: null, declined: null, preapproval: true });
  expect(await seenBy(E6)).toEqual({ version: null, image: null });
});

test("PH-2 waiting for review: the owner reads 'pending' with its version; nobody else sees it", async () => {
  put("player_photo_pending", 1, V1);
  expect(await mine()).toMatchObject({ state: "pending", pending: 1, approved: null });
  expect(await seenBy(E6)).toEqual({ version: null, image: null });
});

test("PH-3 published: the owner reads 'approved'; a co-player sees that version and its image; an outsider sees nothing", async () => {
  localSql(`delete from player_photo_pending where profile_id = '${C}'`);
  put("player_photos", 1, V1);
  expect(await mine()).toMatchObject({ state: "approved", approved: 1, pending: null });
  expect(await seenBy(E6)).toEqual({ version: 1, image: { version: 1, ok: true } });
  expect((await seenBy(F.D)).image).toBeNull();
});

test("PH-4 a replacement waiting: the owner reads 'pending' (v2) with v1 still published; others keep seeing v1 until it is approved", async () => {
  put("player_photo_pending", 2, V2);
  expect(await mine()).toMatchObject({ state: "pending", pending: 2, approved: 1 });
  expect(await seenBy(E6)).toEqual({ version: 1, image: { version: 1, ok: true } });
});

test("PH-5 the replacement declined: the owner reads 'declined' (v2), v1 stays published and seen", async () => {
  localSql(`delete from player_photo_pending where profile_id = '${C}'`);
  put("player_photo_declined", 2);
  expect(await mine()).toMatchObject({ state: "declined", declined: 2, approved: 1 });
  expect((await seenBy(E6)).image).toEqual({ version: 1, ok: true });
});

test("PH-6 blocked: the co-player who blocks C no longer sees C's photo; unblocking brings it back", async () => {
  signIn(E6);
  expect((await supabase.rpc("block_player", { p_profile: C })).error).toBeNull();
  try {
    expect((await seenBy(E6)).image).toBeNull();
  } finally {
    signIn(E6);
    await supabase.rpc("unblock_player", { p_profile: C });
  }
  expect((await seenBy(E6)).image).toEqual({ version: 1, ok: true });
});

test("PH-7 removed by the owner (remove_player_photo): 'none' for the owner, nothing for others, the old refusal gone too", async () => {
  signIn(C);
  expect((await supabase.rpc("remove_player_photo")).data).toBe(true);
  expect(await mine()).toMatchObject({ state: "none", approved: null, declined: null });
  expect(await seenBy(E6)).toEqual({ version: null, image: null });
  signIn(C);
  expect((await supabase.rpc("remove_player_photo")).data).toBe(false);      // removing again: nothing to remove, no error
});
