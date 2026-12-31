// Payment journeys: the journeys' local-only checks first, then the app's payment switch pointed at THIS process's
// stand-in website (server.ts, 127.0.0.1 only) and the website's own code pointed at the local test API.
require("../journeys/env.js");
const env = globalThis.__journeyEnv;
const { createHmac } = require("node:crypto");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (claims) => {
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64({ iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 86400, ...claims });
  return `${head}.${body}.${createHmac("sha256", env.API_JWT_SECRET).update(`${head}.${body}`).digest("base64url")}`;
};
process.env.PAYDB_PORT = process.env.PAYDB_PORT || "54391";
process.env.EXPO_PUBLIC_FEE_PAYMENTS = "1";
process.env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS = "gateway.example";   // Main's fake gateway (src/lib/payments/testing), a placeholder host
process.env.EXPO_PUBLIC_PAYMENT_DEV_SERVER = `http://127.0.0.1:${process.env.PAYDB_PORT}`;
process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = sign({ role: "anon" });
process.env.SUPABASE_SERVICE_ROLE_KEY = sign({ role: "service_role" });
process.env.NATIVE_PAYMENTS = "1";
