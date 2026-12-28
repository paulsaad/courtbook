/**
 * Draft 128 (Main, 28 Dec): a blocked account's calls are refused with `account_closed` (HTTP 403). Any such answer is
 * reported here, by account, so the pending-deletion screen (lib/deletionGate.ts) reads the account's state at once.
 * No imports: lib/query.ts reports into it without a cycle.
 */
export function isAccountClosed(error: unknown): boolean {
  const e = (error ?? {}) as { message?: unknown };
  return typeof e.message === "string" && /\baccount_closed\b/.test(e.message);
}
let refusedFor: string | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of [...listeners]) l(); };
export function noteAccountClosed(userId: string | null) { refusedFor = userId; emit(); }
export function clearAccountClosed() { refusedFor = null; emit(); }
export const subscribeRefused = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const refusedAccount = () => refusedFor;
/** tests only */
export function __resetAccountClosed() { refusedFor = null; listeners.clear(); }
