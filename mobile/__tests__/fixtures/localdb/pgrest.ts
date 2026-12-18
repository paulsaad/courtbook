/**
 * Campaign C2/C3 (16 Dec): a small stand-in for PostgREST so the app's REAL client code (lib/desk/source.ts, lib/...)
 * runs against a REAL local PostgreSQL built from this tree's migrations. LOCAL ONLY: the tests that use it are skipped
 * unless LOCAL_DB names a scratch database (never staging or production; the name must start with "club090" or "aux").
 *
 * What it reproduces of PostgREST (the parts the app relies on):
 * - rpc(fn, args): named arguments, each cast to the parameter's type; the caller is `authenticated` with
 *   request.jwt.claim.sub = the account (or `anon` without an account), in one transaction per call, so RLS, grants,
 *   SECURITY DEFINER checks and deferred constraints (checked at COMMIT, e.g. last_owner) all apply.
 *   Answer: setof → array of rows; a composite → one object; a scalar/jsonb → the value. Error → { message, code }.
 * - from(table).select(cols).eq/lt/gt/order/single/maybeSingle, and delete().eq().select(): a plain SELECT/DELETE
 *   under RLS as the same caller.
 * - a "network" switch: `cut` makes the next calls fail before or AFTER reaching the database (a lost answer: the
 *   transaction commits, the app gets a network error), to test uncertainty handling against real state.
 */
// The pg driver is loaded only when a local database is named (LOCAL_DB): in CI it always is (mobile-checks.yml builds
// the template and installs the driver), and dbName() fails a CI run without it; a developer machine without a
// database skips these suites.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
const pg: any = process.env.LOCAL_DB ? require(process.env.PG_MODULE ? `${process.env.PG_MODULE}/pg` : "/tmp/pgdeps/node_modules/pg") : null;

type Err = { message: string; code?: string; details?: string; hint?: string };
type Answer = { data: unknown; error: Err | null };
type Sig = { names: string[]; types: string[]; defaults: number; set: boolean; composite: boolean };
export type Cut = "none" | "before" | "after";

export function dbName(): string | null {
  const n = process.env.LOCAL_DB;
  // Paul (16 Dec): in CI these suites RUN against the real database; a missing database there is a failure, never a skip
  if (!n && process.env.CI) throw new Error("LOCAL_DB is not set in CI: the localdb suites must run against the template database (mobile-checks.yml builds it)");
  if (!n) return null;
  if (!/^(club090|aux)[a-z0-9_]*$/.test(n)) throw new Error(`refusing LOCAL_DB=${n}: scratch databases only`);
  return n;
}

export class LocalDb {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pool: any;
  private sigs = new Map<string, Sig[]>();
  constructor(database: string) {
    this.pool = new pg.Pool({ host: "/var/run/postgresql", user: process.env.PGUSER ?? "root", database, max: 8 });
    // an idle connection closed by the server (the scratch database dropped at the end) is not a test failure
    this.pool.on("error", () => {});
  }
  async end() { await this.pool.end(); }
  async sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query(text, params)).rows as T[];
  }
  /** A fresh scratch copy of `template` named `name` (dropped first). */
  static async copy(template: string, name: string): Promise<LocalDb> {
    if (!/^(club090|aux)[a-z0-9_]*$/.test(name)) throw new Error("scratch names only");
    const admin = new pg.Client({ host: "/var/run/postgresql", user: process.env.PGUSER ?? "root", database: "postgres" });
    await admin.connect();
    await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1`, [name]);
    await admin.query(`drop database if exists ${name}`);
    await admin.query(`create database ${name} template ${template}`);
    await admin.end();
    return new LocalDb(name);
  }
  static async drop(name: string) {
    const admin = new pg.Client({ host: "/var/run/postgresql", user: process.env.PGUSER ?? "root", database: "postgres" });
    await admin.connect();
    await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1`, [name]);
    await admin.query(`drop database if exists ${name}`);
    await admin.end();
  }
  private async sig(fn: string): Promise<Sig[]> {
    if (!this.sigs.has(fn)) {
      const r = await this.sql<{ names: string[] | null; types: string[]; defaults: number; set: boolean; composite: boolean }>(
        `select p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types,
                p.pronargdefaults as defaults, p.proretset as set, (ty.typtype = 'c') as composite
           from pg_proc p join pg_namespace s on s.oid = p.pronamespace join pg_type ty on ty.oid = p.prorettype
          where s.nspname = 'public' and p.proname = $1`, [fn]);
      this.sigs.set(fn, r.map((x) => ({ names: (x.names ?? []).slice(0, x.types.length), types: x.types, defaults: x.defaults, set: x.set, composite: x.composite })));
    }
    return this.sigs.get(fn)!;
  }
  /** One caller's client (the shape of supabase-js the app uses). `sub` null = signed out (anon). */
  client(sub: string | null, net: { cut: Cut; calls: number; delay?: [number, number]; freshSignIn?: boolean } = { cut: "none", calls: 0 }) {
    const db = this;
    const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
    async function run(text: string, params: unknown[]): Promise<Answer> {
      const r = await run0(text, params);
      // round 2 (WS2): the answer is held back after the commit (a slow network) — answers arrive out of order
      await sleep(net.delay?.[1] ?? 0);
      return r;
    }
    async function run0(text: string, params: unknown[]): Promise<Answer> {
      net.calls++;
      await sleep(net.delay?.[0] ?? 0);   // the request is held back before it reaches the database
      if (net.cut === "before") return Promise.reject(new TypeError("Network request failed"));
      const c = await db.pool.connect();
      try {
        await c.query("begin");
        if (sub) { await c.query("set local role authenticated"); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]); }
        else await c.query("set local role anon");
        // opt-in: a sign-in a moment ago (Supabase's amr claim), for calls that need a recent sign-in (account deletion)
        if (sub && net.freshSignIn) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
        const r = await c.query(text, params);
        await c.query("commit");
        if (net.cut === "after") throw Object.assign(new TypeError("Network request failed"), { landed: true });
        return { data: r, error: null };
      } catch (e) {
        if ((e as { landed?: boolean }).landed) throw e;
        await c.query("rollback").catch(() => {});
        const pe = e as { message: string; code?: string; detail?: string; hint?: string };
        return { data: null, error: { message: pe.message, code: pe.code, details: pe.detail, hint: pe.hint } };
      } finally { c.release(); }
    }
    return {
      async rpc(fn: string, args: Record<string, unknown> = {}): Promise<Answer> {
        const sigs = await db.sig(fn);
        const keys = Object.keys(args).filter((k) => args[k] !== undefined);
        const s = sigs.find((g) => keys.every((k) => g.names.includes(k)) && g.names.slice(0, g.names.length - g.defaults).every((n) => keys.includes(n)));
        // PostgREST's answer for a function it cannot match: PGRST202 (the app reads this as "not deployed")
        if (!s) return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}(${keys.join(", ")}) in the schema cache` } };
        const params = keys.map((k) => { const v = args[k]; const t = s.types[s.names.indexOf(k)]; return t === "jsonb" || t === "json" ? JSON.stringify(v) : v; });
        const list = keys.map((k, i) => `${k} => $${i + 1}::${s.types[s.names.indexOf(k)]}`).join(", ");
        const text = s.set || s.composite ? `select * from public.${fn}(${list})` : `select public.${fn}(${list}) as v`;
        const r = await run(text, params);
        if (r.error) return r;
        const rows = (r.data as { rows: Record<string, unknown>[] }).rows.map(numbers);
        return { data: s.set ? rows : s.composite ? rows[0] ?? null : rows[0]?.v ?? null, error: null };
      },
      from(table: string) { return new Query(run, table); },
    };
  }
}

/** PostgREST sends numeric/bigint as JSON numbers; pg gives strings. */
function numbers(row: Record<string, unknown>) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) o[k] = typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && v.length < 16 ? Number(v) : v instanceof Date ? v.toISOString() : v;
  return o;
}

class Query implements PromiseLike<Answer> {
  private where: string[] = []; private params: unknown[] = []; private ord = ""; private one: "" | "single" | "maybe" = "";
  private cols = "*"; private del = false; private ret = false; private row: Record<string, unknown> | null = null; private upd: Record<string, unknown> | null = null;
  constructor(private run: (t: string, p: unknown[]) => Promise<Answer>, private table: string) {}
  select(cols = "*") { if (this.del || this.upd || this.row) this.ret = true; else this.cols = cols; return this; }
  /** update(row).eq(…).select(…): PostgREST answers the rows it changed (none when RLS hides them: no error) */
  update(row: Record<string, unknown>) { this.upd = row; return this; }
  delete() { this.del = true; return this; }
  /** insert(row): one row, as the app's chat does (match_messages). A duplicate id answers 23505 as PostgREST does. */
  insert(row: Record<string, unknown>) { this.row = row; return this; }
  private op(c: string, o: string, v: unknown) { this.params.push(v); this.where.push(`${c} ${o} $${this.params.length}`); return this; }
  eq(c: string, v: unknown) { return this.op(c, "=", v); }
  lt(c: string, v: unknown) { return this.op(c, "<", v); }
  gt(c: string, v: unknown) { return this.op(c, ">", v); }
  order(c: string, o?: { ascending?: boolean }) { this.ord = ` order by ${c}${o?.ascending === false ? " desc" : ""}`; return this; }
  single() { this.one = "single"; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  then<A, B>(ok?: ((v: Answer) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    if (this.row) {
      const keys = Object.keys(this.row);
      return this.run(`insert into public.${this.table} (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})${this.ret ? " returning *" : ""}`, keys.map((k) => this.row![k]))
        .then((r) => (r.error ? r : { data: this.ret ? (r.data as { rows: Record<string, unknown>[] }).rows.map(numbers) : null, error: null })).then(ok, bad);
    }
    if (this.upd) {
      const keys = Object.keys(this.upd), n = this.params.length;
      const w = this.where.length ? ` where ${this.where.join(" and ")}` : "";
      return this.run(`update public.${this.table} set ${keys.map((k, i) => `${k} = $${n + i + 1}`).join(", ")}${w} returning *`, [...this.params, ...keys.map((k) => this.upd![k])])
        .then((r) => (r.error ? r : { data: this.ret ? (r.data as { rows: Record<string, unknown>[] }).rows.map(numbers) : null, error: null })).then(ok, bad);
    }
    const w = this.where.length ? ` where ${this.where.join(" and ")}` : "";
    const text = this.del ? `delete from public.${this.table}${w}${this.ret ? " returning *" : ""}` : `select ${this.cols} from public.${this.table}${w}${this.ord}`;
    return this.run(text, this.params).then((r) => {
      if (r.error) return r;
      const rows = (r.data as { rows: Record<string, unknown>[] }).rows.map(numbers);
      if (this.one === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
      if (this.one === "maybe") return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    }).then(ok, bad);
  }
}

export const CED = "c9000000-0000-4000-8000-0000000c0001";
export const TRI = "c9000000-0000-4000-8000-0000000c0002";
export const U = (n: number) => `c9000000-0000-4000-8000-00000000a00${n}`;
export const PEOPLE = { owner: U(1), manager: U(2), receptionist: U(3), otherClubStaff: U(4), admin: U(5), player: U(6) };

/**
 * The app's `supabase` module, for code that imports it directly (lib/reserve.ts, lib/quote.ts): `rpc(fn, args)`
 * returns a builder with setHeader("Authorization", "Bearer <account id>") (the tests' token IS the account id) and
 * abortSignal(); awaiting it runs the call as that account. `fault()` decides, per call, whether the network drops it
 * before it reaches the database, after it committed (the answer is lost), or not at all.
 */
export function supabaseLike(db: LocalDb, fault: () => Cut = () => "none", defaultSub: () => string | null = () => null) {
  const counts = { calls: 0, before: 0, after: 0 };
  return {
    counts,
    rpc(fn: string, args: Record<string, unknown> = {}) {
      let sub = defaultSub();
      const b = {
        setHeader(k: string, v: string) { if (k.toLowerCase() === "authorization") sub = v.replace(/^Bearer\s+/i, "") || null; return b; },
        abortSignal() { return b; },
        then<A, B>(ok?: ((v: Answer) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
          const cut = fault(); counts.calls++; if (cut !== "none") counts[cut]++;
          return db.client(sub, { cut, calls: 0 }).rpc(fn, args).then(ok, bad);
        },
      };
      return b;
    },
  };
}

/** A small seeded generator (mulberry32): every campaign prints its seed, and the same seed replays the same run. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}

/**
 * 18 Dec (s11): the release stage above the s8 template, in the reviewed order, read from release/requirements.json
 * (0150 onwards), so every localdb suite runs on the stage this tree is released against instead of its own list.
 * `upto` stops after that migration number (a suite testing one migration's own behaviour).
 */
export function releaseStageAboveS8(upto?: string): string[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const req = require("../../../release/requirements.json") as { backend: { stage: { drafts: string[] } } };
  const files = req.backend.stage.drafts.map((f) => f.replace(/^.*\//, "").replace(/\.sql$/, "")).filter((f) => f.slice(0, 4) >= "0150");
  return upto ? files.filter((f) => f.slice(0, 4) <= upto) : files;
}
export async function applyReleaseStage(db: LocalDb, upto?: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require("fs") as typeof import("fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { join } = require("path") as typeof import("path");
  for (const f of releaseStageAboveS8(upto)) await db.sql(readFileSync(join(__dirname, `../../../../supabase/migrations/${f}.sql`), "utf8"));
}
