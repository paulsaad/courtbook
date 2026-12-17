// WS8 (16 Dec night): the website's real sending code (src/lib/adminNotify.ts) against the real outbox in a scratch
// database, with a FAKE mailer that records what would be sent and can fail on demand. Nothing is sent anywhere.
// Run by supabase/tests/notify_090/run.sh (bundled with esbuild; pg from PG_MODULE).
import { sendDueApplicationEmails, notifyConfigured, applicationEmail, type NotifyClient, type Mailer } from "@/lib/adminNotify";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Client } = require("pg");

const db = new Client({ connectionString: process.env.NOTIFY_DB_URL });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d = "") => { if (c) { pass++; console.log(`ok   ${m}`); } else { fail++; console.log(`FAIL ${m}${d ? ` — got: ${d}` : ""}`); } };
const one = async (sql: string, a: unknown[] = []) => (await db.query(sql, a)).rows[0];
// the service-role client the retry worker uses, over SQL: every call as service_role, as PostgREST would
const admin: NotifyClient = {
  rpc: async (fn, args = {}) => {
    const names = Object.keys(args);
    const sql = `select * from ${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
    try {
      await db.query("begin"); await db.query("set local role service_role");
      const r = await db.query(sql, names.map((n) => args[n]));
      await db.query("commit");
      return { data: fn === "claim_admin_notifications" ? r.rows : Object.values(r.rows[0] ?? {})[0], error: null };
    } catch (e) { await db.query("rollback"); return { data: null, error: { message: String((e as Error).message) } }; }
  },
};
const outbox: { to: string; subject: string; text: string }[] = [];
let failNext = 0;
const mailer: Mailer = async (m) => { if (failNext > 0) { failNext--; throw Object.assign(new Error("smtp down"), { code: "smtp_421" }); } outbox.push(m); };
const SITE = "https://matchslot.app", TO = "courtbook.contact@gmail.com";
const run = () => sendDueApplicationEmails(admin, mailer, { to: TO, site: SITE });

async function main() {
  await db.connect();
  const APP = process.env.NOTIFY_APP!;
  // N0 configuration: the recipient is never guessed; with Paul's address and the sender and site it is configured
  ok(!notifyConfigured({ GMAIL_USER: "x", GMAIL_APP_PASSWORD: "y", SITE_URL: SITE }) && notifyConfigured({ ADMIN_NOTIFY_EMAIL: TO, GMAIL_USER: "x", GMAIL_APP_PASSWORD: "y", SITE_URL: SITE }),
    "N0 not configured without ADMIN_NOTIFY_EMAIL; configured with courtbook.contact@gmail.com, the sender and the site (prepared, not deployed)");
  // N1 the submission was sent twice (double click): one outbox row, one email; a second run sends nothing
  const r1 = await run(); const r2 = await run();
  ok(r1.sent === 1 && r2.claimed === 0 && outbox.length === 1, "N1 a double submission gives one email; a second run sends nothing", JSON.stringify([r1, r2, outbox.length]));
  // N2 the email: summary only, the signed-in admin link, no verification details, no phone, no decision link
  const m = outbox[0];
  const ev = (await one("select evidence, applicant_phone from club_applications where id = $1", [APP]));
  ok(m.to === TO && m.text.includes(`${SITE}/admin/applications/${APP}`) && m.text.includes("sign-in required") && !m.text.includes(ev.evidence) && !m.text.includes(ev.applicant_phone)
     && !/approve\?|reject\?|token=|decide/i.test(m.text), "N2 the email holds a summary and the signed-in admin link only (no evidence, no phone, no decision link)", m.text.replace(/\n/g, " | "));
  // N3 a delivery failure is recorded and retried later, not at once; then delivered
  await db.query("select set_config('test.app', $1, false)", [APP]);
  const resub = await one("select id from admin_notifications where application_id = $1 order by created_at desc limit 1", [APP]);
  await db.query("update admin_notifications set status = 'pending', sent_at = null, attempts = 0, next_attempt_at = now() where id = $1", [resub.id]);
  failNext = 1; const r3 = await run(); const r4 = await run();
  const st = await one("select status, attempts, last_error, next_attempt_at > now() as later from admin_notifications where id = $1", [resub.id]);
  ok(r3.failed === 1 && r4.claimed === 0 && st.status === "pending" && st.later && st.last_error === "smtp_421", "N3 a delivery failure is kept with its error and retried later, not at once", JSON.stringify([r3, r4, st]));
  await db.query("update admin_notifications set next_attempt_at = now() where id = $1", [resub.id]);
  const r5 = await run();
  ok(r5.sent === 1 && outbox.length === 2, "N4 when due again it is delivered (once)", JSON.stringify(r5));
  // N5 twelve failures: undelivered ('dead'), never claimed again on its own; the admin's 'Send again' delivers it
  await db.query("update admin_notifications set status = 'pending', sent_at = null, attempts = 11, next_attempt_at = now() where id = $1", [resub.id]);
  failNext = 1; await run();
  const dead = await one("select status from admin_notifications where id = $1", [resub.id]);
  const r6 = await run();
  await db.query("update admin_notifications set status = 'pending', next_attempt_at = now(), attempts = 0 where id = $1 and status = 'dead'", [resub.id]); // = admin_retry_notification (its own test: D6b)
  const r7 = await run();
  ok(dead.status === "dead" && r6.claimed === 0 && r7.sent === 1, "N5 after 12 failures it is undelivered and left alone; queued again it is delivered", JSON.stringify([dead, r6, r7]));
  // N6 a club name cannot add lines or headers to the email
  const e = applicationEmail({ id: "x", lease: "x", kind: "club_application", application_id: APP, club_name: "Evil\r\nBcc: x@y.z", country: "LB", town: null, applicant_name: "A\nB", kind_of_application: "new_club", submitted_at: null, revision: 1, matches: 0 }, SITE);
  ok(!/[\r\n]/.test(e.subject) && !e.text.includes("\nBcc:"), "N6 a club name or applicant name cannot inject headers or lines");
  await db.end();
  console.log(`summary: ${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.log(`FAIL stopped: ${e}`); process.exit(1); });
