// The stand-in for hosted Supabase behind staging_check_full.sh: PostgREST and the database are real; Auth's admin and
// password calls, and Realtime, are emulated. LOCAL ONLY.
// Realtime here: a trigger logs every change of notifications in commit order. An INSERT or UPDATE reaches a subscriber
// only if its filter matches and the row is readable through row security AS THAT PERSON; a DELETE reaches everyone, if
// the publication sends deletes (row security cannot be asked about a row that is gone). That is hosted Realtime's rule.
import { createClient as realClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { jwt } from "../api/lib.mjs";
const psql = (...c) => execFileSync("psql", ["local", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...c.flatMap((x) => ["-c", x])], { encoding: "utf8" }).trim();
const people = new Map();
const tokenFor = (id) => jwt({ sub: id, role: "authenticated", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() });
const subOf = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).sub;
export function createClient(_url, key, opts) {
  const { accessToken, ...rest } = opts ?? {};
  const c = realClient(process.env.API_URL, key, rest);
  let token = key; const channels = new Set();
  c.auth.admin.createUser = async ({ email }) => { const id = randomUUID(); psql(`insert into auth.users (id, email) values ('${id}', '${email}')`); people.set(email, id); return { data: { user: { id } }, error: null }; };
  c.auth.signInWithPassword = async ({ email }) => ({ data: { session: { access_token: tokenFor(people.get(email)) } }, error: null });
  c.auth.getUser = async (t) => ({ data: { user: { id: subOf(t) } }, error: null });
  c.removeChannel = async (ch) => { ch.stop(); channels.delete(ch); };
  c.channel = () => {
    const on = []; let timer;
    const ch = {
      on: (k, f, cb) => { on.push({ k, f, cb }); return ch; }, stop: () => clearInterval(timer),
      subscribe: (cb) => { void (async () => {
        if (accessToken) token = await accessToken();
        const me = subOf(token); let at = Number(psql("select coalesce(max(seq), 0) from staging_meta.rt_log"));
        timer = setInterval(() => {
          for (const line of psql(`select seq, op, id, profile_id from staging_meta.rt_log where seq > ${at} order by seq`).split("\n").filter(Boolean)) {
            const [seq, op, id, owner] = line.split("|"); at = Number(seq);
            const sends = psql(`select case '${op}' when 'DELETE' then pubdelete when 'INSERT' then pubinsert else pubupdate end from pg_publication where pubname = 'supabase_realtime'`) === "t";
            for (const { f, cb: hit } of on) {
              if (f.event === undefined || !sends || f.event !== op || (f.filter && f.filter !== `profile_id=eq.${owner}`)) continue;
              if (op !== "DELETE" && psql(`set role authenticated`, `select set_config('request.jwt.claim.sub', '${me}', false), set_config('request.jwt.claims', '{"sub":"${me}","role":"authenticated"}', false)`, `select count(*) from public.notifications where id = '${id}'`).split("\n").at(-1) !== "1") continue;
              hit(op === "DELETE" ? { old: { id } } : { new: { id } });
            }
          }
        }, 200);
        setTimeout(() => { cb("SUBSCRIBED"); on.filter((o) => o.k === "system").forEach((o) => o.cb({ extension: "postgres_changes", status: "ok" })); }, 10);
      })(); return ch; },
    };
    channels.add(ch); return ch;
  };
  return c;
}
