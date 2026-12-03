// Apple token storage and revocation (0112): access G, storing S, deletion makes it due D, leases L, outcomes R,
// retention X, unlinking U. See apple_tokens.sh. The database never sees a token in clear: the tests store opaque bytes.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];
const U = (n) => `9a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let pn = 0;
async function person() {
  const id = U(++pn);
  await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617098${String(pn).padStart(4, "0")}`]);
  await q("update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id, `zz apple ${pn}`]);
  return id;
}
async function session(who) {   // who = null: the server (service role, no user)
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who === "anon") { await c.query("set local role anon"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else if (who) {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  } else { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  return {
    async run(sql, args) { try { const r = await c.query(sql, args); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted */ } await c.end(); },
  };
}
const as = async (who, sql, args = []) => { const s = await session(who); const r = await s.run(sql, args); await s.end(); return r; };
const srv = (sql, args = []) => as(null, sql, args);
const short = (r) => (r.ok ? "ok" : r.err.replace(/^.*?ERROR:\s*/, "").slice(0, 70));
const blob = (tag) => `\\x${"ab".repeat(40)}${tag.toString(16).padStart(2, "0")}`;
const nonce = `\\x${"00".repeat(11)}01`;
const store = (p, sub, tag, key = "k1") => srv("select apple_token_store($1, $2, $3::bytea, $4::bytea, $5) as r", [p, sub, blob(tag), nonce, key]);
const rows = (p) => q("select * from apple_tokens where profile_id = $1 order by apple_sub", [p]);
const closeAndRemove = async (p) => {
  const c = await as(p, "select close_my_account('web')");
  const d = await q("select delete_account_data($1) as r", [p]).then(() => true, (e) => e.message);
  return c.ok && d === true ? true : `${short(c)} / ${d}`;
};

// ---------- G: nobody but the server reaches tokens ----------
{
  const P = await person();
  await store(P, "sub.g", 1);
  for (const who of ["anon", P]) {
    const label = who === "anon" ? "anon" : "a signed-in player (the owner)";
    const r = await as(who, "select count(*)::int as n from apple_tokens");
    rep(`G1 ${label} cannot read apple_tokens`, !r.ok || r.rows[0].n === 0, short(r));
    const w = await as(who, "insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id) values ($1, 'x', $2::bytea, $3::bytea, 'k1')", [P, blob(2), nonce]);
    rep(`G2 ${label} cannot write apple_tokens`, !w.ok, short(w));
    for (const f of ["apple_token_store($1, 'x', '\\x00'::bytea, '\\x00'::bytea, 'k1')", "apple_token_claim($1, 5)", "apple_token_pending($1)",
                     "apple_token_begin_revocation($1)", "apple_token_forget($1, 'sub.g')", "apple_token_expire()"]) {
      const r2 = await as(who, `select ${f.replace(/\$1/g, `'${P}'::uuid`)}`);
      rep(`G3 ${label} cannot call ${f.split("(")[0]}`, !r2.ok && /permission denied|forbidden/.test(r2.err), short(r2));
    }
  }
  const sr = await srv("select count(*)::int as n from apple_tokens");
  rep("G4 even the server key cannot read the table directly (functions only)", !sr.ok && /permission denied/.test(sr.err), short(sr));
  const grants = await q(`select grantee, privilege_type from information_schema.role_table_grants
                          where table_name = 'apple_tokens' and grantee in ('anon','authenticated','service_role','public')`);
  rep("G5 no table grant to any application role", grants.length === 0, JSON.stringify(grants));
  rep("G6 row security is on", (await one("select relrowsecurity from pg_class where relname = 'apple_tokens'")) === true);
  const fk = await one("select count(*)::int from pg_constraint where conrelid = 'apple_tokens'::regclass and contype = 'f'");
  rep("G7 no foreign key (the row outlives the account for at most 72 h)", fk === 0, String(fk));
  // impersonation through the server key: a user's token on the service role is still refused
  const s = await session(P); await s.run("reset role"); await s.run("set local role service_role");
  const imp = await s.run("select apple_token_claim(null, 5)"); await s.end();
  rep("G8 a call carrying a user identity is refused even with the service role", !imp.ok && /forbidden/.test(imp.err), short(imp));
}

// ---------- S: storing ----------
{
  const P = await person();
  const a = await store(P, "sub.s", 1);
  rep("S1 the server stores a token", a.ok && a.rows[0].r === "stored", short(a));
  const b = await store(P, "sub.s", 2, "k2");
  const r = await rows(P);
  rep("S2 a newer token replaces the old one (one row per account and Apple id)", b.ok && r.length === 1 && r[0].key_id === "k2"
      && r[0].ciphertext.at(-1) === 2, JSON.stringify(r.map((x) => [x.key_id, x.ciphertext.at(-1)])));
  await store(P, "sub.s2", 3);
  rep("S3 a second Apple identity on the same account gets its own row", (await rows(P)).length === 2);
  const bad = await srv("select apple_token_store($1, 'sub.x', $2::bytea, '\\x0001'::bytea, 'k1')", [P, blob(4)]);
  rep("S4 a nonce that is not 12 bytes is refused", !bad.ok, short(bad));
  const badKey = await srv("select apple_token_store($1, 'sub.x', $2::bytea, $3::bytea, 'Key With Spaces')", [P, blob(4), nonce]);
  rep("S5 a malformed key id is refused", !badKey.ok, short(badKey));
  const nf = await store("9a000000-0000-4000-8000-999999999999", "sub.nf", 1);
  rep("S6 an unknown account is refused (not_found)", !nf.ok && /not_found/.test(nf.err), short(nf));
  const nul = await srv("select apple_token_store($1, null, $2::bytea, $3::bytea, 'k1')", [P, blob(4), nonce]);
  rep("S7 a missing Apple id is refused", !nul.ok && /bad_request/.test(nul.err), short(nul));
  const C = await person();
  await as(C, "select close_my_account('web')");
  const cl = await store(C, "sub.c", 1);
  rep("S8 a closing account is refused (account_closed)", !cl.ok && /account_closed/.test(cl.err), short(cl));
  rep("S9 pending counts the account's tokens", (await srv("select apple_token_pending($1) as n", [P])).rows?.[0]?.n === 2);
}

// ---------- D: deletion makes revocation due ----------
let DUE;
{
  const P = await person();
  await store(P, "sub.d", 1);
  const before = await srv("select * from apple_token_claim($1, 5)", [P]);
  rep("D0 nothing is due while the account is live", before.ok && before.rows.length === 0, short(before));
  rep("D0b the data step runs", (await closeAndRemove(P)) === true);
  const r = await rows(P);
  const hours = r[0] ? (new Date(r[0].revoke_deadline) - new Date(r[0].revoke_after)) / 3.6e6 : null;
  rep("D1 the data step makes revocation due, with a 72-hour deadline", r.length === 1 && r[0].revoke_after !== null && Math.abs(hours - 72) < 0.01,
      JSON.stringify(r.map((x) => [x.revoke_after, x.revoke_deadline])));
  const again = await srv("select apple_token_begin_revocation($1) as n", [P]);
  const r2 = await rows(P);
  rep("D2 asking again (the pipeline before step D) neither extends nor resets the deadline", again.ok && again.rows[0].n === 1
      && r2[0] && String(r2[0].revoke_deadline) === String(r[0]?.revoke_deadline), short(again));
  DUE = P;
}

// ---------- L: leases ----------
{
  const P = DUE;
  const s1 = await session(null), s2 = await session(null);
  const c1 = await s1.run("select id from apple_token_claim($1, 5)", [P]);
  const c2p = s2.run("select id from apple_token_claim($1, 5)", [P]);
  await new Promise((r) => setTimeout(r, 200));
  await s1.end(); const c2 = await c2p; await s2.end();
  rep("L1 the first run claims the due token", c1.ok && c1.rows.length === 1, short(c1));
  rep("L2 a concurrent run does not get the same token", c2.ok && c2.rows.length === 0, JSON.stringify(c2.rows ?? c2.err));
  const c3 = await srv("select id from apple_token_claim(null, 5)");
  rep("L3 nor does a later run while the lease holds", c3.ok && !c3.rows.some((x) => x.id === c1.rows?.[0]?.id), short(c3));
  await q("update apple_tokens set lease_until = now() - interval '1 second' where profile_id = $1", [P]);
  const c4 = await srv("select id from apple_token_claim($1, 5)", [P]);
  rep("L4 an expired lease (a crashed run) is claimed again", c4.ok && c4.rows.length === 1, short(c4));
}

// ---------- R: outcomes ----------
{
  const P = DUE;
  const id = await one("select id from apple_tokens where profile_id = $1", [P]);
  const r1 = await srv("select apple_token_result($1, 'retry', 'apple_unavailable') as r", [id]);
  const t = (await rows(P))[0];
  const mins = t ? (new Date(t.next_attempt_at) - Date.now()) / 6e4 : null;
  rep("R1 Apple unavailable: retried later with backoff (about 2 minutes, attempt 1)", r1.ok && r1.rows[0].r === "retry" && t?.attempts === 1
      && mins > 1.5 && mins < 2.5 && t.lease_until === null, `${short(r1)} ${t?.attempts} ${mins}`);
  const c = await srv("select id from apple_token_claim($1, 5)", [P]);
  rep("R2 not claimed again before its next attempt", c.ok && c.rows.length === 0);
  // near the deadline: the next attempt would fall after it, so this was the last one and the row goes
  await q("update apple_tokens set revoke_deadline = now() + interval '1 minute' where id = $1", [id]);
  const r3 = await srv("select apple_token_result($1, 'retry', 'apple_unavailable') as r", [id]);
  rep("R3 past the 72 hours: deleted, reported as expired", r3.ok && r3.rows[0].r === "expired" && (await rows(P)).length === 0, short(r3));
  const r4 = await srv("select apple_token_result($1, 'revoked') as r", [id]);
  rep("R4 a late result for a deleted row is harmless (gone)", r4.ok && r4.rows[0].r === "gone", short(r4));

  const Q = await person(); await store(Q, "sub.r", 1); await closeAndRemove(Q);
  const qid = await one("select id from apple_tokens where profile_id = $1", [Q]);
  const ok = await srv("select apple_token_result($1, 'revoked') as r", [qid]);
  rep("R5 revoked: the row is deleted at once", ok.ok && ok.rows[0].r === "deleted" && (await rows(Q)).length === 0, short(ok));
  const again = await srv("select apple_token_result($1, 'revoked') as r", [qid]);
  rep("R6 idempotent: a repeated success changes nothing", again.ok && again.rows[0].r === "gone", short(again));

  const V = await person(); await store(V, "sub.v", 1); await closeAndRemove(V);
  const vid = await one("select id from apple_tokens where profile_id = $1", [V]);
  const inv = await srv("select apple_token_result($1, 'invalid_token') as r", [vid]);
  rep("R7 Apple says the token is no longer valid: deleted", inv.ok && inv.rows[0].r === "deleted" && (await rows(V)).length === 0, short(inv));

  const W = await person(); await store(W, "sub.w", 1);
  const wid = await one("select id from apple_tokens where profile_id = $1", [W]);
  const nd = await srv("select apple_token_result($1, 'revoked')", [wid]);
  rep("R8 a result for a token that is not due is refused (a live account's token is never deleted that way)", !nd.ok && /not_due/.test(nd.err), short(nd));
  const bo = await srv("select apple_token_result($1, 'maybe')", [wid]);
  rep("R9 an unknown outcome is refused", !bo.ok && /bad_outcome/.test(bo.err), short(bo));
  await srv("select apple_token_begin_revocation($1)", [W]);
  const leak = await srv("select apple_token_result($1, 'retry', $2)", [wid, "Bearer eyJhbGciOi.secret"]);
  rep("R10 an error text can only be a short code: a token or header cannot be written into last_error", !leak.ok, short(leak));
  const stillRow = (await rows(W))[0];
  rep("R10b and nothing was recorded", stillRow?.last_error === null && stillRow?.attempts === 0);
  const rs = await store(W, "sub.w", 9);
  rep("S10 a token being revoked is never replaced by a newer one", rs.ok && rs.rows[0].r === "being_revoked" && (await rows(W))[0].ciphertext.at(-1) === 1, short(rs));
}

// ---------- X: retention ----------
{
  const P = await person(); await store(P, "sub.x", 1); await closeAndRemove(P);
  await srv("select apple_token_begin_revocation($1)", [P]);     // (already due through the data step; independent of it here)
  await q("update apple_tokens set revoke_deadline = now() - interval '1 minute', revoke_after = now() - interval '73 hours' where profile_id = $1", [P]);
  const c = await srv("select id from apple_token_claim($1, 5)", [P]);
  rep("X1 a token past its deadline is never attempted again", c.ok && c.rows.length === 0);
  const e = await srv("select apple_token_expire() as n");
  rep("X2 the sweep deletes it", e.ok && e.rows[0].n >= 1 && (await rows(P)).length === 0, short(e));
  const stale = await one("select count(*)::int from apple_tokens where revoke_deadline <= now()");
  rep("X3 invariant: no token is kept past its deadline after a sweep", stale === 0, String(stale));
  const live = await person(); await store(live, "sub.live", 1);
  await srv("select apple_token_expire()");
  rep("X4 the sweep leaves a live account's token alone", (await rows(live)).length === 1);
}

// ---------- U: unlinking ----------
{
  const P = await person(); await store(P, "sub.u", 1);
  const f = await srv("select apple_token_forget($1, 'sub.u') as r", [P]);
  rep("U1 an Apple identity removed from the account: its token is forgotten", f.ok && f.rows[0].r === true && (await rows(P)).length === 0, short(f));
  const Q = await person(); await store(Q, "sub.u2", 1); await closeAndRemove(Q);
  const g = await srv("select apple_token_forget($1, 'sub.u2') as r", [Q]);
  rep("U2 a token being revoked is not forgotten (the revocation still runs)", g.ok && g.rows[0].r === false && (await rows(Q)).length === 1, short(g));
}

// ---------- P: pausing capture (forward recovery) stops new tokens only ----------
{
  const Due = await person(); await store(Due, "sub.p1", 1); await closeAndRemove(Due);
  const Live = await person(); await store(Live, "sub.p2", 1);
  await q("insert into app_settings (key, value) values ('apple_token_capture_paused', 'on') on conflict (key) do update set value = 'on'");
  const n = await person();
  const r = await store(n, "sub.p3", 1);
  rep("P1 paused: a new token is refused (capture_paused) and nothing is stored", !r.ok && /capture_paused/.test(r.err) && (await rows(n)).length === 0, short(r));
  const rp = await store(Live, "sub.p2", 2);
  rep("P2 paused: an existing token is not replaced either", !rp.ok && (await rows(Live))[0].ciphertext.at(-1) === 1, short(rp));
  const c = await srv("select id from apple_token_claim($1, 5)", [Due]);
  const res = c.rows?.[0] ? await srv("select apple_token_result($1, 'revoked') as r", [c.rows[0].id]) : { ok: false, err: "nothing claimed" };
  rep("P3 paused: a due revocation still runs and is recorded", res.ok && res.rows[0].r === "deleted", short(res));
  const X = await person(); await store(X, "sub.p4", 1).catch(() => null);   // refused while paused: set one up directly
  await q("insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id, revoke_after, revoke_deadline, next_attempt_at) values ($1, 'sub.p4', $2::bytea, $3::bytea, 'k1', now() - interval '73 hours', now() - interval '1 hour', now())", [X, blob(1), nonce]);
  const e = await srv("select apple_token_expire() as n");
  rep("P4 paused: the 72-hour expiry still deletes", e.ok && e.rows[0].n >= 1 && (await rows(X)).length === 0, short(e));
  const b = await srv("select apple_token_begin_revocation($1) as n", [Live]);
  rep("P5 paused: a deletion still makes the account's tokens due", b.ok && b.rows[0].n === 1, short(b));
  await q("update app_settings set value = 'off' where key = 'apple_token_capture_paused'");
  const ok = await store(n, "sub.p3", 1);
  rep("P6 resumed: capture works again", ok.ok && ok.rows[0].r === "stored", short(ok));
  const recov = (await import("node:fs")).readFileSync("supabase/recovery/0112_pause_capture.sql", "utf8");
  rep("P7 the pause file changes the one setting only", /insert into app_settings \(key, value\) values \('apple_token_capture_paused', 'on'\)/.test(recov)
      && !/apple_tokens|delete|drop|update apple/i.test(recov.replace(/apple_token_capture_paused/g, "").replace(/^--.*$/gm, "")));
}

await admin.end();
console.log(`\nchecks: ${oks + fails}, failures: ${fails}`);
process.exit(fails ? 1 : 0);
