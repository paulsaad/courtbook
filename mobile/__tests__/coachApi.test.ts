/**
 * 18 Dec (WS8–WS13): the coaching contract on the phone (lib/coach/api.ts). Refusals come back as plain words, never as
 * server codes; anything unexpected in an answer is refused, never guessed; money is the server's cents.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import {
  WORDS, refusal, missing, offeringProblem, emptyFields, owed, usd, parseApplication, createLesson, updateLesson, saveHours, readMyCoach,
  type CoachFields, type RpcClient,
} from "../lib/coach/api";

const fake = (answer: { data?: unknown; error?: unknown } | Error) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const c: RpcClient = { rpc: async (fn, args) => { calls.push({ fn, args }); if (answer instanceof Error) throw answer; return { data: answer.data ?? null, error: answer.error ?? null }; } };
  return { c, calls };
};
const full = (): CoachFields => ({ ...emptyFields(), display_name: "Rami", sports: ["padel"], levels: ["beginner"], town_id: "t-1",
  offerings: [{ kind: "individual", sport: "padel", minutes: 60, price_cents: 3000, capacity: null }], phone: "+961 70 123 456", declaration: true });

describe("refusals in words", () => {
  it.each(Object.keys(WORDS).filter((k) => k !== "network" && k !== "unknown"))("%s", (code) => {
    expect(refusal({ message: `P0001: ${code}` })).toEqual({ code, text: WORDS[code] });
  });
  it("a lost connection and anything else", () => {
    expect(refusal(new Error("TypeError: Network request failed")).code).toBe("network");
    expect(refusal({ message: "duplicate key value violates unique constraint" })).toEqual({ code: "unknown", text: WORDS.unknown });
    for (const t of Object.values(WORDS)) expect(t).not.toMatch(/_|P0001|null|undefined/);
  });
});

describe("what still has to be filled before sending", () => {
  it("a complete application lacks nothing", () => expect(missing(full())).toEqual([]));
  it("an empty one lists everything, in the screen's order", () =>
    expect(missing(emptyFields())).toEqual(["name", "sports", "levels", "town", "offerings", "phone", "declaration"]));
  it("areas instead of a town are enough; a bad phone or a broken lesson type is not", () => {
    expect(missing({ ...full(), town_id: null, areas: "Tripoli, Koura" })).toEqual([]);
    expect(missing({ ...full(), phone: "12" })).toEqual(["phone"]);
    expect(missing({ ...full(), offerings: [{ kind: "group", sport: "padel", minutes: 60, price_cents: 2000, capacity: 1 }] })).toEqual(["offerings"]);
  });
  it("lesson types: sport, 30–240 minutes, $0–$1,000, groups of 2–30", () => {
    const o = full().offerings[0];
    expect(offeringProblem(o)).toBeNull();
    expect(offeringProblem({ ...o, sport: "" })).toBe("Choose a sport.");
    expect(offeringProblem({ ...o, minutes: 20 })).toMatch(/30 to 240/);
    expect(offeringProblem({ ...o, price_cents: 100001 })).toMatch(/\$1,000/);
    expect(offeringProblem({ ...o, kind: "group", capacity: 31 })).toMatch(/2 to 30/);
    expect(offeringProblem({ ...o, kind: "group", capacity: 6 })).toBeNull();
  });
});

describe("money is the server's cents", () => {
  it("owed never goes below zero; dollars without stray decimals", () => {
    expect(owed({ price_cents: 3000, paid_cents: 1000 })).toBe(2000);
    expect(owed({ price_cents: 3000, paid_cents: 3500 })).toBe(0);
    expect(usd(3000)).toBe("$30"); expect(usd(2550)).toBe("$25.50"); expect(usd(0)).toBe("$0");
  });
});

describe("calls and answers", () => {
  it("a new lesson carries its request id and whether time outside the weekly hours was confirmed", async () => {
    const { c, calls } = fake({ data: [{ id: "l-1" }] });
    const l = { kind: "individual" as const, sport: "padel", start: "2026-12-20T08:00:00Z", minutes: 60, capacity: null, place_club_id: null, place_text: null, note: null,
      participants: [{ client_id: "cl-1", price_cents: 3000 }] };
    expect(await createLesson("req-1", l, false, c)).toEqual({ ok: true, value: "l-1" });
    expect(calls[0]).toEqual({ fn: "create_lesson", args: { p_request: "req-1", p_lesson: l, p_confirm_outside: false } });
    const u = fake({ error: { message: "stale_revision" } });
    expect(await updateLesson("l-1", 3, l, true, u.c)).toEqual({ ok: false, code: "stale_revision", text: WORDS.stale_revision });
    expect(u.calls[0].args).toMatchObject({ p_lesson: "l-1", p_rev: 3, p_confirm_outside: true });
  });
  it("an answer of the wrong shape is refused, not guessed", async () => {
    expect(await createLesson("r", {} as never, false, fake({ data: [{ id: 5 }] }).c)).toMatchObject({ ok: false, code: "unknown" });
    expect(await readMyCoach(fake({ data: [{ coach_id: "c-1", status: "approved", listed: true }] }).c)).toEqual({ ok: true, value: { coach_id: "c-1", status: "approved", listed: true } });
    expect(await readMyCoach(fake({ data: null }).c)).toEqual({ ok: true, value: null });
    expect(await saveHours([], fake(new Error("Network request failed")).c)).toMatchObject({ ok: false, code: "network" });
  });
  it("an application with an unknown status is not shown as anything", () => {
    expect(() => parseApplication({ id: "a", revision: 1, status: "hacked", reason: null, fields: {}, updated_at: "x" })).toThrow();
  });
});
