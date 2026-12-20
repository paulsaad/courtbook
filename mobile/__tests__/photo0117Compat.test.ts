/**
 * Profile photos with uploads ON (0.8.0 plan §7 F7): every answer the website's route gives today (0117 contract,
 * src/app/api/player-photo/route.ts) is read from the route's own source, so a sentence or status changed there fails
 * here. The app must show the server's sentence for refusals, keep the current photo, never say "not confirmed" for a
 * refusal, and never retry.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PHOTO_TEXT, uploadPhoto } from "../lib/playerPhoto";

const route = readFileSync(join(__dirname, "..", "..", "src", "app", "api", "player-photo", "route.ts"), "utf8");
const answers = [...route.matchAll(/(\w+): \{ status: (\d{3}), error: "([^"]+)"/g)].map((m) => ({ name: m[1], status: Number(m[2]), error: m[3] }));
const file = { uri: "file:///p.jpg", type: "image/jpeg", size: 1000 };
const deps = (status: number, body: unknown) => ({
  online: () => true, session: async () => ({ userId: "me", token: "tok" }), server: "https://staging.example",
  send: jest.fn(async () => ({ status, body })),
}) as never;

it("the route's table is found (account closed, suspended, too many, paused, rules, superseded, flagged, unavailable, busy)", () => {
  expect(answers.map((a) => a.name).sort()).toEqual(
    ["account_closed", "busy", "flagged", "rules_not_accepted", "superseded", "suspended", "too_many_uploads", "unavailable", "uploads_paused"].sort());
});

it.each(answers.map((a) => [a.name, a] as const))("%s: the server's own sentence, nothing stored, not retried, never 'not confirmed'", async (_n, a) => {
  const d = deps(a.status, { error: a.error });
  const r = await uploadPhoto(file as never, d, "me");
  expect(r.ok).toBe(false);
  expect((r as { message: string }).message).toBe(a.error);
  expect((r as { uncertain?: boolean }).uncertain).toBeUndefined();
  expect((d as unknown as { send: jest.Mock }).send).toHaveBeenCalledTimes(1);
});

it("published at once (0117: no pre-approval): the new version, state approved", async () => {
  expect(await uploadPhoto(file as never, deps(200, { version: 7, state: "approved" }), "me")).toEqual({ ok: true, version: 7, state: "approved" });
  expect(await uploadPhoto(file as never, deps(200, { version: 8 }), "me")).toEqual({ ok: true, version: 8, state: "approved" });
});

it("the three 503s keep their own sentence (paused, screening unavailable, daily cap), never all 'paused'", () => {
  const by = (n: string) => answers.find((a) => a.name === n)!.error;
  expect(by("uploads_paused")).toBe(PHOTO_TEXT.paused);
  expect(by("unavailable")).toBe(PHOTO_TEXT.screeningUnavailable);
  expect(by("busy")).toBe(PHOTO_TEXT.dailyCapReached);
});
