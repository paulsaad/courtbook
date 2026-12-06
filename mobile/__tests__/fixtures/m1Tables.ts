/**
 * Test fixture (M1, 0.8.0): many screen tests describe the server with the old table fixtures (`from("bookings")`,
 * `from("payments")`, nested `clubs`/`courts`). The app now reads through the owner-only functions of CONTRACT-080 §1.
 * This adapter answers those functions from the SAME table fixtures, converted to the contract's flattened rows with the
 * owner column set to the signed-in test account, so the existing screen expectations keep testing the same behaviour.
 * Tests of the M1 refusals themselves (another player's row, missing function) are in m1OwnerReads/m1Screens.
 */
type Answer = { data: unknown; error: unknown };
type Chain = { select: (c?: string) => Chain; eq: (c: string, v: unknown) => Chain; maybeSingle: () => Promise<Answer>; in?: (c: string, v: unknown) => Promise<Answer> };
type Obj = Record<string, unknown>;

function flatBooking(b: Obj, owner: string): Obj {
  const c = (b.clubs ?? b.club ?? {}) as Obj;
  const ct = (b.courts ?? b.court ?? null) as Obj | null;
  return {
    // every server row has its club (CONTRACT-080 §1); old fixtures that omit it get a fixed test club id
    id: b.id, player_id: owner, club_id: b.club_id ?? "club-fixture", status: b.status, start_at: b.start_at, end_at: b.end_at,
    hold_expires_at: b.hold_expires_at ?? null, price_usd: b.price_usd ?? null, fee_usd: b.fee_usd ?? null,
    club_name: c.name, club_slug: c.slug, club_timezone: c.timezone, club_cancel_cutoff_hours: c.cancel_cutoff_hours,
    club_location_url: c.location_url ?? null, club_payment_mode: c.payment_mode ?? null, club_lat: c.lat ?? null, club_lng: c.lng ?? null,
    court_name: ct?.name ?? null, court_sport: ct?.sport ?? null,
  };
}

export function m1FromTables(from: (t: string) => Chain, owner: () => string) {
  return async (fn: string, args: Obj | undefined): Promise<Answer | undefined> => {
    if (fn === "my_booking") {
      const r = await from("bookings").select("*").eq("id", args!.p_booking).maybeSingle();
      if (r.error) return r;
      return { data: r.data ? [flatBooking(r.data as Obj, owner())] : [], error: null };
    }
    if (fn === "my_booking_payment") {
      const r = await from("payments").select("*").eq("booking_id", args!.p_booking).maybeSingle();
      if (r.error || !r.data) return r.error ? r : { data: [], error: null };
      const p = r.data as Obj;
      return { data: [{ id: p.id ?? `pay-${String(args!.p_booking)}`, ...p, booking_id: args!.p_booking, profile_id: owner() }], error: null };
    }
    if (fn === "my_postable_bookings") {
      const r = (await (from("bookings").select("*") as unknown as PromiseLike<Answer>)) as Answer;
      if (r.error) return r;
      return { data: ((r.data ?? []) as Obj[]).map((b) => ({ ...flatBooking(b, owner()), game_id: b.game_id ?? null })), error: null };
    }
    return undefined;
  };
}

/** Wraps a jest rpc mock: the M1 functions are answered from the table fixtures, everything else as the test set it. */
export function installM1Tables(supabase: { rpc: jest.Mock; from: jest.Mock }, owner: () => string = () => "me") {
  const before = supabase.rpc.getMockImplementation();
  const m1 = m1FromTables((t) => supabase.from(t) as Chain, owner);
  supabase.rpc.mockImplementation(async (fn: string, args?: Obj) => (await m1(fn, args)) ?? (before ? before(fn, args) : undefined));
}
