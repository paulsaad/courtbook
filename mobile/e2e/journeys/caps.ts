/**
 * The stage's capabilities (e2e/caps.sh, set by the runners): a journey needing an interface the stage lacks is
 * declared with `when(cap)` and reported SKIPPED; one that checks the stage WITHOUT it uses `unless(cap)`.
 * Run outside a runner (CAPS unset): every gated journey is skipped, never silently passed.
 */
const raw = process.env.CAPS;
export const caps = new Set((raw ?? "").split(",").filter(Boolean));
export const known = raw !== undefined;
export const has = (c: string) => caps.has(c);
export const when = (c: string) => (known && caps.has(c) ? test : test.skip);
export const unless = (c: string) => (known && !caps.has(c) ? test : test.skip);
