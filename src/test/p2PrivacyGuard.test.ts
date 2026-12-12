// Paul's P2 (12 Dec; review of #441): customer names, phones and search terms never travel where routine logs keep
// them. Static guards over the website's code plus the monitoring scrubber, beyond the browser journey (P2-URL).
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DATA_COLLECTION, scrubEvent, scrubBreadcrumb, normalizeUrl } from "@/lib/monitoring";

const ROOT = join(__dirname, "..");
const files = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
const SRC = files(ROOT).map((p) => ({ p: p.slice(ROOT.length + 1), s: readFileSync(p, "utf8") }));
const hits = (re: RegExp, only?: RegExp) => SRC.filter((f) => (!only || only.test(f.p)) && re.test(f.s)).map((f) => f.p);

describe("P2: no customer data in addresses or routine logs", () => {
  it("database calls send their arguments in the request body: no rpc with { get: true } or { head: true }", () => {
    expect(hits(/\.rpc\([^)]*\{\s*(get|head)\s*:\s*true/)).toEqual([]);
  });
  it("no table filter on a name or phone column (a REST filter is a query string, kept in the API's request log)", () => {
    expect(hits(/\.(eq|neq|ilike|like|in|textSearch|match)\(\s*["'`](guest_name|guest_phone|contact_phone|phone|name|email)["'`]/)).toEqual([]);
    expect(hits(/\.or\(\s*`[^`]*(guest_name|guest_phone|phone)\./)).toEqual([]);
  });
  it("the staff workspace never builds an address with a search or a customer key", () => {
    expect(hits(/[?&](q|c)=\$\{|searchParams\.set\(\s*["'](q|c)["']|URLSearchParams\(\{[^}]*\bq\b\s*[:,}]/, /^app\/staff\//)).toEqual([]);
  });
  it("search state is never stored: no cookie, browser storage or IndexedDB in the customer and booking searches (review of #441, final)", () => {
    const SEARCH = /^app\/staff\/\[slug\]\/(customers\/|bookings\/|everyDateHandoff|memberOf|access|useAccessGuard)/;
    expect(hits(/localStorage|sessionStorage|indexedDB|document\.cookie|cookies\(\)|\.cookies\.(set|delete)/, SEARCH)).toEqual([]);
    // and no server code under the staff workspace writes a cookie at all
    expect(hits(/\.set\(\s*(cookieName|["'`]ms_)/, /^app\/staff\//)).toEqual([]);
    // the searches reach the server only as server-action POSTs: the search pages contain no GET form with a name field
    expect(hits(/method=["']get["'][^>]*>[\s\S]{0,800}name=["']q["']/i, SEARCH)).toEqual([]);
  });
  it("server logs in the website print no request body, form value, search or customer field", () => {
    const logs = SRC.flatMap((f) => [...f.s.matchAll(/console\.(log|info|warn|error)\(([^;]*)\);/g)].map((m) => `${f.p}: ${m[2]}`));
    expect(logs.filter((l) => /form\.get|formData|await req(uest)?\.(json|text|formData)|\bq\b|search|guest_name|guest_phone|phone|customer/i.test(l))).toEqual([]);
  });
  it("monitoring collects no cookies, headers, bodies or query strings", () => {
    expect(DATA_COLLECTION).toMatchObject({ cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, userInfo: false });
    const ev = scrubEvent({
      request: { method: "POST", url: "https://matchslot.app/staff/cedars/customers?q=Rana%2071", cookies: { ms_customers_q: "x" }, data: "q=Rana", query_string: "q=Rana", headers: { cookie: "ms_customers_q=x" } },
      breadcrumbs: [{ category: "fetch", data: { method: "POST", url: "https://x.supabase.co/rest/v1/rpc/club_customers?p_search=Rana", status_code: 200 } }],
    } as never)!;
    const all = JSON.stringify(ev);
    expect(all).not.toMatch(/Rana|ms_customers|cookie|query_string|q=/i);
    expect(normalizeUrl("https://matchslot.app/staff/cedars/bookings?q=71%20444")).not.toMatch(/\?|71/);
    expect(JSON.stringify(scrubBreadcrumb({ category: "navigation", data: { from: "/staff/cedars/customers?c=guest:Rana|71", to: "/staff/cedars" } }))).not.toMatch(/Rana|guest:/);
  });
});
