// The launched website from outside, READ ONLY (Main, 29 Dec): GET requests and refused POSTs without a session, nothing
// is created. Run after launch steps 5 and 9:
//   WEB=https://courtbook-three.vercel.app COMMIT=<40 hex> PUBLIC=0 node .github/scripts/launch-site-check.mjs   (hidden address)
//   WEB=https://matchslot.app COMMIT=<40 hex> PUBLIC=1 node .github/scripts/launch-site-check.mjs                 (after the domain move)
// LOCKED=1: the opposite, from an outsider: nothing may open. BYPASS: Vercel's automation bypass while the site is locked.
// Exit 0 only if every line is ok.
const WEB = (process.env.WEB ?? "").replace(/\/+$/, ""), COMMIT = process.env.COMMIT ?? "", PUBLIC = process.env.PUBLIC === "1";
const LIVE = process.env.EXPECT_REF ?? "lgujfbwunokobjxlvpuf", STAGING = "pwznauyioqykdwodwpvx";
if (!/^https:\/\/[a-z0-9.-]+$/.test(WEB) && !(process.env.LAUNCH_CHECK_LOCAL === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(WEB))) { console.log("WEB must be an https origin"); process.exit(2); }
const BYPASS = process.env.BYPASS ?? "", LOCKED = process.env.LOCKED === "1";
let bad = 0; const ok = (n, p, d = "") => { console.log(`${p ? "ok   " : "FAIL "} ${n}${d ? ` — ${d}` : ""}`); if (!p) bad++; };
const get = async (p, o = {}) => { try { const r = await fetch(WEB + p, { redirect: "manual", ...o, headers: { "cache-control": "no-cache", ...(BYPASS ? { "x-vercel-protection-bypass": BYPASS } : {}), ...(o.headers ?? {}) } }); return { s: r.status, h: r.headers, t: await r.text() }; } catch (e) { return { s: 0, h: new Headers(), t: String(e.message) }; } };
const post = (p, b) => get(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

// LOCKED=1: an outsider without the bypass. Every address must stop at Vercel's login, before our code runs.
if (LOCKED) {
  if (BYPASS) { console.log("LOCKED must be asked without the bypass"); process.exit(2); }
  for (const p of ["/", "/login", "/clubs", "/admin", "/api/health", "/api/health/m1", "/robots.txt", "/privacy", "/api/internal/deletions/retry"]) {
    const r = await get(p), to = r.h?.get?.("location") ?? "";
    ok(`outsider refused: ${p}`, (r.s === 401 || ([302, 307, 308].includes(r.s) && /^https:\/\/vercel\.com\//.test(to))) && !/"ok":true|"m1"|_next\/static/.test(r.t), `HTTP ${r.s}`);
  }
  console.log(bad ? `outsider check: ${bad} FAILED, the site is OPEN` : "outsider check: all refused"); process.exit(bad ? 1 : 0);
}
const h = await get("/api/health"); ok("the site runs and its database answers", h.s === 200 && /"ok":true/.test(h.t), `HTTP ${h.s}`);
const m = await get("/api/health/m1"); let mj = {}; try { mj = JSON.parse(m.t); } catch { /* not JSON */ }
ok("it is the new website, at the reviewed commit", m.s === 200 && mj.m1 === "switched" && (!COMMIT || mj.commit === COMMIT), `commit ${mj.commit ?? "none"}`);
const home = await get("/"); ok("home opens", home.s === 200, `HTTP ${home.s}`);
const login = await get("/login"); ok("sign-in opens (not the legal-pages-only site)", login.s === 200, `HTTP ${login.s}`);
const js = [...new Set([...`${home.t}${login.t}`.matchAll(/\/_next\/static\/[^"'\\ ]+\.js/g)].map((x) => x[0]))].slice(0, 60);
let code = home.t + login.t; for (const f of js) code += (await get(f)).t;
ok("its code names the production database and never staging's", code.includes(LIVE) && !code.includes(STAGING), `${js.length} script files read`);
const serverJwt = [...code.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)].some((x) => { try { return JSON.parse(Buffer.from(x[1], "base64url")).role !== "anon"; } catch { return false; } });
ok("no server key in its code", !/sb_secret_[\w-]{10,}/.test(code) && !serverJwt);
for (const p of ["/privacy", "/terms", "/delete-account", "/support"]) { const r = await get(p); ok(`${p} opens, final`, r.s === 200 && !/data-pending/.test(r.t), `HTTP ${r.s}`); }
const pv = (await get("/privacy")).t; ok("the privacy page has the lesson-request text", /Lesson requests/.test(pv), (pv.replace(/<[^>]*>/g, "").match(/Last updated:\s*([0-9]{1,2} \w+ 20\d\d)/) ?? [])[1] ?? "");
const push = await get("/api/internal/push/send"); ok("the push sender is closed to visitors", [401, 403, 404, 405, 503].includes(push.s), `HTTP ${push.s}`);
const del = await get("/api/internal/deletions/retry"); ok("the deletion worker is closed to visitors", [401, 403, 404, 405, 503].includes(del.s), `HTTP ${del.s}`);
for (const [p, b] of [["/api/pay/start", { bookingId: "00000000-0000-4000-8000-000000000000" }], ["/api/pay/simulate", { paymentId: "00000000-0000-4000-8000-000000000000" }], ["/api/player-photo", {}]]) { const r = await post(p, b); ok(`${p} does nothing without a session`, r.s >= 400 && r.s < 600 && r.s !== 500, `HTTP ${r.s}`); }
const rb = await get("/robots.txt");
if (PUBLIC) {
  ok("search engines may read the public pages", /allow: \//i.test(rb.t) && !/^disallow: \/$/im.test(rb.t));
  const w = await fetch("https://www.matchslot.app/terms", { redirect: "manual" }).catch(() => null); ok("www goes to matchslot.app", !!w && [301, 307, 308].includes(w.status) && (w.headers.get("location") ?? "").startsWith("https://matchslot.app"));
} else ok("search engines are kept out of the hidden address", /^disallow: \/$/im.test(rb.t));
console.log(bad ? `launch site check: ${bad} FAILED` : "launch site check: all ok"); process.exit(bad ? 1 : 0);
