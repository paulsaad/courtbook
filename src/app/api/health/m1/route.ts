import { NextResponse } from "next/server";

/**
 * M1 stage marker (PR #292 §8.1). The restrict migration (0126) is applied only when the website SERVING TRAFFIC on that
 * environment answers here with {"m1":"switched"}: its staff calendar and admin tools read bookings and payments through
 * the 0125 functions, not the tables. A website from before the switch has no such route (404), so the preflight refuses.
 * `commit` is the deployed commit (Vercel sets VERCEL_GIT_COMMIT_SHA); the preflight also requires it to contain the
 * switch commit. No secrets, nothing about the setup. Never cached.
 */
export const dynamic = "force-dynamic";

export const M1_STAGE = "switched";

export async function GET() {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? null;
  return NextResponse.json(
    { m1: M1_STAGE, commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit : null },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
