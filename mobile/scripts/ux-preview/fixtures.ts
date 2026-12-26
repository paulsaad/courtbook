// Anonymised preview fixtures (test clubs and first names only). Times are relative to the preview clock.
export const NOW = new Date("2026-12-26T09:30:00Z");   // Saturday 11:30 in Beirut
const at = (h: number, d = 0) => new Date(Date.UTC(2026, 11, 26 + d, h - 2, 0)).toISOString();
export const directory = [
  { next_free_at: at(14), sports: ["padel", "tennis"] }, { next_free_at: at(16), sports: ["padel"] },
  { next_free_at: at(18), sports: ["football", "basketball"] }, { next_free_at: at(19), sports: ["squash", "tennis"] },
  { next_free_at: at(20), sports: ["volleyball", "pickleball", "badminton"] }, { next_free_at: at(9, 1), sports: ["padel"] },
];
export const agenda = [
  { kind: "booking", id: "b1", start_at: at(19), end_at: at(20, 0).replace("T18", "T18"), club_name: "Batroun Padel Club", club_slug: "batroun", timezone: "Asia/Beirut", title: "Court 2", status: "confirmed", role: "player" },
];
export const games = [
  { match_id: "g1", club_id: "c1", club_name: "Batroun Padel Club", club_slug: "batroun", town: "Batroun", sport: "padel", start_at: at(18), end_at: at(19), level_min: 3, level_max: 5, level_legacy: false, my_level: 4, players_needed: 4, joined: 2, note: "Friendly doubles, bring water", organizer_name: "Rana", join_mode: "open", i_joined: false, booking_id: "b9", court_name: "Court 1" },
  { match_id: "g2", club_id: "c2", club_name: "Koura Tennis Courts", club_slug: "koura", town: "Koura", sport: "tennis", start_at: at(10, 1), end_at: at(11, 1), level_min: 2, level_max: 4, level_legacy: false, my_level: 4, players_needed: 2, joined: 1, note: null, organizer_name: "Karim", join_mode: "approval", i_joined: false, booking_id: null, court_name: null },
  { match_id: "g3", club_id: "c3", club_name: "Tripoli Sports Hub", club_slug: "tripoli", town: "Tripoli", sport: "football", start_at: at(20, 1), end_at: at(21, 1), level_min: null, level_max: null, level_legacy: false, my_level: null, players_needed: 10, joined: 7, note: null, organizer_name: "Ali", join_mode: "open", i_joined: false, booking_id: "b8", court_name: "Pitch A" },
];
