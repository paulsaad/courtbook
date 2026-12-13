/** Paul's P2: the calendar's "Search every date" hands its name or phone to the Bookings page in this module's memory
 *  only (a client-side navigation keeps it; a reload, a new tab or another club does not). Taken once. */
let pending: { slug: string; q: string } | null = null;
export function handOff(slug: string, q: string) { pending = { slug, q }; }
export function takeHandOff(slug: string): string | null {
  const p = pending; pending = null;
  return p && p.slug === slug ? p.q : null;
}
