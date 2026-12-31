// Journeys run against the LOCAL test API only (mobile/e2e/db/build.sh). Refuses anything else before any test runs.
const fs = require("node:fs");
let env = {};
try { env = Object.fromEntries(fs.readFileSync("/tmp/courtbook-api/env", "utf8").trim().split("\n").map((l) => l.split("="))); } catch { /* checked below */ }
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.API_URL ?? "") || env.API_DB !== "courtbook_api" || !env.API_JWT_SECRET) {
  throw new Error("journeys: no local test API (run mobile/e2e/journeys/run.sh). Refusing to run against anything else.");
}
for (const k of ["EXPO_PUBLIC_SUPABASE_URL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) {
  if (process.env[k] && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(process.env[k])) throw new Error(`journeys: ${k} is not local; refusing.`);
}
globalThis.__journeyEnv = env;
