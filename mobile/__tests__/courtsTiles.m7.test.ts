/** Main M7a (27 Dec): each free court carries its own sport, so a multi-sport club's summary can name it. */
import { tilesFor } from "../lib/courts";
it("tilesFor carries court_sport on each free court", () => {
  const row = (court_id: string, court_sport: string) => ({ club_id: "c", club_name: "C", timezone: "Asia/Beirut", court_id, court_name: court_id, court_sport,
    start_at: "2026-12-27T16:00:00Z", free_minutes: 60, slot_minutes: 30 });
  const t = tilesFor([row("k1", "padel"), row("k2", "tennis")] as never, "c", 60);
  expect(t[0].freeCourts).toEqual([{ id: "k1", name: "k1", sport: "padel" }, { id: "k2", name: "k2", sport: "tennis" }]);
});
