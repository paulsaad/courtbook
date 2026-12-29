/**
 * Draft 128 (28 Dec, Paul D1): from the deletion request on, the database refuses every call of that account except
 * the deletion status and recovery calls, with the error `account_closed` (HTTP 403). The website answers that with
 * one page, /account-pending: the request's state, "Keep my account" while it can still be kept, otherwise sign-out.
 * Without draft 128 nothing here ever fires (no such error is sent).
 */
export const ACCOUNT_PENDING_PATH = "/account-pending";

/** The gate's refusal as postgrest-js reports it ({ code: "42501", message: "account_closed" }). */
export function isAccountClosed(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { message?: unknown }).message === "account_closed";
}

/** The account a request was made as: the `sub` of its own bearer token. Not verified, and used only to compare. */
function accountOf(input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]): string | null {
  try {
    const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization") ?? "";
    const part = h.replace(/^Bearer /i, "").split(".")[1];
    const sub = (JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: unknown }).sub;
    return typeof sub === "string" && sub ? sub : null;
  } catch { return null; }
}

/**
 * A fetch for the browser's Supabase client: when the Data API answers a call with the gate's refusal, `onClosed` runs
 * (once per answer) with the account the refused call was made as. The answer itself is returned unchanged, so the
 * calling code still sees its error.
 */
export function closedAwareFetch(base: typeof fetch, onClosed: (account: string | null) => void): typeof fetch {
  return async (input, init) => {
    const res = await base(input, init);
    if (res.status === 403) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (/\/(rest|graphql)\/v1(\/|\?|$)/.test(url)) {
        try { if (isAccountClosed(JSON.parse(await res.clone().text()))) onClosed(accountOf(input, init)); } catch { /* not the gate's answer */ }
      }
    }
    return res;
  };
}
