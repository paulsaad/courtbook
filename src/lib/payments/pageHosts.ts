import { normaliseHosts } from "../paymentPage";
import type { PaymentProvider } from "./provider";

/**
 * A2 (8 Dec): THE authoritative contract for where a payment page may be: per provider, written here and reviewed like
 * code, never taken from configuration alone. The rule itself (exact host, https, plain form, no credentials, default
 * port) is src/lib/paymentPage.ts, byte-identical to the app's mobile/lib/paymentPage.ts, so website and app agree.
 *
 *   simulated  never opens a page (it answers at once, demo clubs only)
 *   whish      EMPTY until Whish documents its payment-page hosts in writing. Do not invent or guess them: with an
 *              empty list no Whish page can be opened, and an attempt whose page is refused stays unresolved and is
 *              settled by asking Whish (reconciliation), never closed by CourtBook.
 *   any other  none (an unknown provider is refused)
 *
 * PAYMENT_PAGE_HOSTS (optional) can only NARROW this list for a deployment, never add to it: a host that is not here
 * is a configuration error (paymentConfigProblem: page_hosts_not_authorised) and is ignored.
 */
export const PROVIDER_PAGE_HOSTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  simulated: Object.freeze([] as string[]),
  whish: Object.freeze([] as string[]),
});

export function reviewedHosts(provider: string): string[] {
  return Object.prototype.hasOwnProperty.call(PROVIDER_PAGE_HOSTS, provider) ? normaliseHosts(PROVIDER_PAGE_HOSTS[provider]) : [];
}

/** The hosts a page from `provider` may be on in this deployment: the reviewed list, narrowed by PAYMENT_PAGE_HOSTS. */
export function pageHostsFor(provider: string, env: Record<string, string | undefined> = process.env): string[] {
  const base = reviewedHosts(provider);
  const narrow = (env.PAYMENT_PAGE_HOSTS ?? "").trim();
  if (!narrow) return base;
  const only = normaliseHosts(narrow);
  return base.filter((h) => only.includes(h));
}

/** PAYMENT_PAGE_HOSTS names a host the provider's reviewed list does not have. */
export function unauthorisedConfiguredHosts(provider: string, env: Record<string, string | undefined> = process.env): string[] {
  const base = reviewedHosts(provider);
  return normaliseHosts(env.PAYMENT_PAGE_HOSTS ?? "").filter((h) => !base.includes(h));
}

/**
 * The hosts for the provider object actually in use. The provider-independent FAKE gateway used by local tests
 * (testing/fakeGateway.ts) declares its own test host; that declaration is honoured only outside a production build,
 * so a real deployment always uses the reviewed list above.
 */
export function pageHostsForProvider(p: PaymentProvider, env: Record<string, string | undefined> = process.env): string[] {
  const t = (p as { testPageHosts?: unknown }).testPageHosts;
  if (env.NODE_ENV !== "production" && Array.isArray(t)) return normaliseHosts(t as string[]);
  return pageHostsFor(p.name, env);
}
