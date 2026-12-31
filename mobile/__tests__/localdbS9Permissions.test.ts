/**
 * Review 16 Dec: after 0153 (the s9 final hardening) every one of the 286 client functions keeps its intended execution
 * permissions. On a REAL local database: the 0.9.0 s8 schema (template), then 0150, 0151, 0152, 0153.
 *  - the 271 functions client-callable at s8 keep exactly their s8 EXECUTE for anon, authenticated and service_role;
 *  - the 15 that 0150, 0151 and 0152 add (0152: admin_report_clubs, admin only inside) are callable by authenticated, never by anon;
 *  - the 18 internal helpers they add are callable by service_role only (16 Dec night: + 3 of the moderation policy);
 *  - the set of client-callable functions is exactly 0153's reviewed list (286), no more, no fewer.
 * LOCAL ONLY. Main's staging postcheck pins the same count on a staging-like database.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { LocalDb, dbName } from "./fixtures/localdb/pgrest";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_s9_permissions";
const MIG = (f: string) => readFileSync(join(__dirname, `../../supabase/migrations/${f}.sql`), "utf8");
const hardening = MIG("0153_s9_internal_helper_grants");
const list = (name: string) => [...new RegExp(`${name} text\\[\\] := array\\[([\\s\\S]*?)\\]::text\\[\\]`).exec(hardening)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const KEPT = list("kept"), INTERNAL = list("internal");
type Acl = { sig: string; anon: boolean; auth: boolean; svc: boolean };
let db: LocalDb;
let before: Map<string, Acl>, after: Map<string, Acl>;

async function acl(): Promise<Map<string, Acl>> {
  const rows = await db.sql<Acl>(`select p.oid::regprocedure::text sig, has_function_privilege('anon', p.oid, 'execute') anon,
      has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') svc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend x where x.objid = p.oid and x.deptype = 'e')`);
  return new Map(rows.map((r) => [r.sig, r]));
}
const client = (m: Map<string, Acl>) => [...m.values()].filter((r) => r.anon || r.auth).map((r) => r.sig).sort();

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);
  before = await acl();
  // as on Supabase, the migrations run as postgres, whose default privileges (supabase_shim.sql, as Supabase's own) give
  // every new function to anon, authenticated and service_role until the migration revokes it
  for (const f of ["0150_club_applications", "0151_staff_account_deletion", "0152_club_reports_policy", "0153_s9_internal_helper_grants"]) await db.sql(`set role postgres;\n${MIG(f)}\n;reset role;`);
  after = await acl();
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

d("s9 permissions after 0153", () => {
  it("0153's reviewed list has 286 client functions and 18 internal helpers (16 Dec night: + 3 of the owner-suspension policy)", () => {
    expect(KEPT).toHaveLength(286);
    expect(new Set(KEPT).size).toBe(286);
    expect(INTERNAL).toHaveLength(18);
  });

  it("the client-callable set is exactly the 286, before s9 it was s8's 271", () => {
    expect(client(before)).toHaveLength(271);
    expect(client(after)).toEqual([...KEPT].sort());
  });

  it("each of s8's 271 keeps exactly its s8 EXECUTE for anon, authenticated and service_role", () => {
    const changed = client(before).filter((sig) => JSON.stringify(before.get(sig)) !== JSON.stringify(after.get(sig)));
    expect(changed).toEqual([]);
  });

  it("the 15 added are for signed-in people only (authenticated yes, anon no)", () => {
    const added = KEPT.filter((sig) => !before.has(sig) || !(before.get(sig)!.anon || before.get(sig)!.auth));
    expect(added).toHaveLength(15);
    for (const sig of added) expect([sig, after.get(sig)!.auth, after.get(sig)!.anon]).toEqual([sig, true, false]);
  });

  it("the 18 internal helpers: service_role only", () => {
    for (const sig of INTERNAL) expect([sig, after.get(sig)]).toEqual([sig, { sig, anon: false, auth: false, svc: true }]);
  });

  it("Main's reviewed list (docs/club/090/s9-permissions-reviewed.txt, sha256 db9dc078…, #511 83ead7a4): every public function's EXECUTE for anon, authenticated and service_role, function by function", () => {
    const text = readFileSync(join(__dirname, "../../docs/club/090/s9-permissions-reviewed.txt"), "utf8");
    expect(createHash("sha256").update(text).digest("hex").slice(0, 16)).toBe("db9dc0786e72ae4a");
    const reviewed = text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("|"));
    const got = [...after.values()].map((r) => [r.sig, String(r.anon), String(r.auth), String(r.svc)]).sort((a, b) => a[0].localeCompare(b[0]));
    const rv = new Map(reviewed.map((r) => [r[0], r.slice(1).join("|")]));
    const diff = got.filter((g) => rv.get(g[0]) !== g.slice(1).join("|")).map((g) => `${g[0]} got ${g.slice(1).join("|")} reviewed ${rv.get(g[0])}`);
    expect(diff).toEqual([]);
    expect(got.length).toBe(reviewed.length);
  });
});
