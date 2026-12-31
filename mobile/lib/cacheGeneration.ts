/**
 * Which account's cache this is. SessionProvider empties the query cache whenever the signed-in person changes
 * (lib/session.tsx) and bumps this number at the same moment. A write made after an await (an RPC that answered late)
 * captures the number before the request and writes only if it is unchanged, so an answer for account A can never
 * land in account B's cache after a switch (overnight review, 5 Dec).
 */
let generation = 0;

export function cacheGeneration(): number {
  return generation;
}

/** Called by SessionProvider right after it empties the cache. */
export function nextCacheGeneration(): void {
  generation += 1;
}
