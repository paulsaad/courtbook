/**
 * 18 Dec (WS8–WS13): the coaching contract on the phone (lib/coach/contract.ts) against Main's s12 (#516, 0159). Refusals come
 * back as plain words, never as server codes; anything unexpected in an answer is refused, never guessed; the server's
 * USD become whole cents and back without drift.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import {
  WORDS, refusal, missing, offeringProblem, emptyFields, owed, usd, toCents, toUsd, parseApplication, parseLesson, parseRange, createLesson, updateLesson,
  submitApplication, setPayment, saveHours, readMyApplicationAndCoach, type CoachFields, type RpcClient,
} from "../lib/coach/contract";

const fake = (answer: { data?: unknown; error?: unknown } | Error) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const c: RpcClient = { rpc: async (fn, args) => { calls.push({ fn, args }); if (answer instanceof Error) throw answer; return { data: answer.data ?? null, error: answer.error ?? null }; } };
  return { c, calls };
};
const full = (): CoachFields => ({ ...emptyFields(), sports: ["padel"], levels: ["beginner"], town_id: "t-1", whatsapp: "+961 70 123 456", price_cents: 3000, declaration: true });

describe("refusals in words (the website's, #516 src/lib/types.ts)", () => {
  it.each(Object.keys(WORDS).filter((k) => k !== "network" && k !== "unknown"))("%s", (code) => {
    expect(refusal({ message: code })).toEqual({ code, text: WORDS[code] });
  });
  it("whole codes only: lesson_in_past is not lesson_past", () => {
    expect(refusal({ message: "lesson_in_past" }).code).toBe("lesson_in_past");
    expect(refusal({ message: "lesson_past" }).code).toBe("lesson_past");
  });
  it("a lost connection and anything else", () => {
    expect(refusal(new Error("TypeError: Network request failed")).code).toBe("network");
    expect(refusal({ message: "duplicate key value violates unique constraint" })).toEqual({ code: "unknown", text: WORDS.unknown });
    for (const t of Object.values(WORDS)) expect(t).not.toMatch(/_|P0001|null|undefined/);
  });
});

describe("what still has to be filled before sending (0159 coach_application_clean)", () => {
  it("a complete application lacks nothing; the price is optional", () => {
    expect(missing(full())).toEqual([]);
    expect(missing({ ...full(), price_cents: null })).toEqual([]);
  });
  it("an empty one lists everything required, in the screen's order", () =>
    expect(missing(emptyFields())).toEqual(["sports", "levels", "town", "declaration"]));   // s12: WhatsApp optional
  it("WhatsApp optional, else 7–15 digits, spaces allowed; price $0–$1,000; bio under 1,000", () => {
    expect(missing({ ...full(), whatsapp: "12" })).toEqual(["whatsapp"]);
    expect(missing({ ...full(), whatsapp: "" })).toEqual([]);
    expect(missing({ ...full(), price_cents: 100001 })).toEqual(["price"]);
    expect(missing({ ...full(), bio: "x".repeat(1001) })).toEqual(["bio"]);
  });
  it("lesson types: sport, 15–480 minutes, $0–$1,000, groups of 2–50", () => {
    const o = { id: null, kind: "individual" as const, sport: "padel", minutes: 60, price_cents: 3000, capacity: null };
    expect(offeringProblem(o)).toBeNull();
    expect(offeringProblem({ ...o, minutes: 10 })).toMatch(/15 minutes/);
    expect(offeringProblem({ ...o, kind: "group", capacity: 51 })).toMatch(/2 to 50/);
  });
});

describe("money: the server's USD as cents", () => {
  it("exact both ways; owed never below zero", () => {
    expect(toCents("25.50")).toBe(2550); expect(toCents(0.1 + 0.2)).toBe(30); expect(toUsd(2550)).toBe(25.5);
    expect(owed({ price_cents: 3000, paid_cents: 3500 })).toBe(0);
    expect(usd(3000)).toBe("$30"); expect(usd(2550)).toBe("$25.50");
  });
});

describe("answers in PostgREST's shapes", () => {
  it("a lesson's time range, with or without a colon in the offset", () => {
    expect(parseRange('["2026-12-20 15:00:00+00","2026-12-20 16:30:00+00")')).toEqual({ start: "2026-12-20T15:00:00.000Z", minutes: 90 });
    expect(parseRange('["2026-12-20T17:00:00+02:00","2026-12-20T18:00:00+02:00")')).toEqual({ start: "2026-12-20T15:00:00.000Z", minutes: 60 });
    expect(() => parseRange("garbage")).toThrow();
  });
  it("a lesson: only participants still in it; USD to cents; a club's name", () => {
    const l = parseLesson({ id: "l", rev: 2, kind: "group", sport: "padel", during: '["2026-12-20 15:00:00+00","2026-12-20 16:00:00+00")', capacity: 4, place_club_id: "k",
      place_text: null, status: "scheduled", note: null, clubs: { name: "Batroun Padel" }, lesson_participants: [
        { id: "p1", client_id: "c1", status: "in", price_usd: "15.00", paid_usd: "5.00", paid_method: "cash", attended: true, coach_clients: { name: "Maya" } },
        { id: "p2", client_id: "c2", status: "left", price_usd: "15.00", paid_usd: "0", paid_method: null, attended: null, coach_clients: { name: "Karim" } }] });
    expect(l).toMatchObject({ rev: 2, place_name: "Batroun Padel", minutes: 60, participants: [{ id: "p1", name: "Maya", price_cents: 1500, paid_cents: 500, method: "cash", attended: true }] });
  });
  it("an application with an unknown status is not shown as anything", () => {
    expect(() => parseApplication({ id: "a", revision: 1, status: "draft", reason: null, data: {}, updated_at: "x" })).toThrow();
  });
  it("my_coach_application: the latest application and the coach row to prefill from", async () => {
    const r = await readMyApplicationAndCoach(fake({ data: { application: { id: "a", revision: 2, status: "changes_requested", reason: "Add a WhatsApp number", updated_at: "2026-12-17T00:00:00Z",
      data: { sports: ["padel"], levels: ["beginner"], town_id: "t-1", bio: null, whatsapp: "", price_usd: 25 } },
      coach: { id: "co", sports: ["tennis"], levels: [], town_id: null, bio: "x", whatsapp: "+96170", price_usd: null, independent_at: null, active: true, blocked: false } } }).c);
    expect(r).toMatchObject({ ok: true, value: { application: { status: "changes_requested", reason: "Add a WhatsApp number", fields: { price_cents: 2500 } }, coach: { id: "co", independent: false } } });
  });
});

describe("calls", () => {
  it("an application: new (no id) or resent at its revision; the data as 0159 reads it", async () => {
    const { c, calls } = fake({ data: { id: "a-1", status: "submitted", revision: 1 } });
    expect(await submitApplication({ id: null, revision: null }, full(), c)).toEqual({ ok: true, value: { id: "a-1", status: "submitted", revision: 1 } });
    expect(calls[0]).toEqual({ fn: "submit_coach_application", args: { p_id: null, p_revision: null, p_data: { sports: ["padel"], levels: ["beginner"], town_id: "t-1", bio: "",
      whatsapp: "+961 70 123 456", price_usd: 30, declaration: true } } });
  });
  it("a new lesson: its clients and one price; an existing one: its revision, never its clients", async () => {
    const { c, calls } = fake({ data: "l-1" });
    const l = { kind: "group" as const, sport: "padel", start: "2026-12-20T15:00:00.000Z", minutes: 90, capacity: 4, place_club_id: null, place_text: "Court 2", note: null,
      participants: [{ client_id: "c1", price_cents: 1500 }, { client_id: "c2", price_cents: 1500 }] };
    expect(await createLesson(l, c)).toEqual({ ok: true, value: "l-1" });
    expect(calls[0].args).toEqual({ p_kind: "group", p_sport: "padel", p_start: l.start, p_minutes: 90, p_capacity: 4, p_place_club: null, p_place_text: "Court 2",
      p_booking: null, p_clients: ["c1", "c2"], p_price: 15, p_note: null });
    const u = fake({ error: { message: "stale_lesson" } });
    expect(await updateLesson("l-1", 3, l, u.c)).toEqual({ ok: false, code: "stale_lesson", text: WORDS.stale_lesson });
    expect(u.calls[0].args).toMatchObject({ p_lesson: "l-1", p_rev: 3 });
    expect(u.calls[0].args).not.toHaveProperty("p_clients");
  });
  it("a payment is the participant's total paid, in USD; nothing paid carries no method", async () => {
    const { c, calls } = fake({});
    await setPayment("p1", 1250, "transfer", c); await setPayment("p1", 0, "cash", c);
    expect(calls.map((x) => x.args)).toEqual([{ p_participant: "p1", p_paid: 12.5, p_method: "transfer" }, { p_participant: "p1", p_paid: 0, p_method: null }]);
  });
  it("wrong-shaped answers and lost connections are refused, not guessed", async () => {
    expect(await createLesson({ kind: "individual", sport: "padel", start: "x", minutes: 60, capacity: null, place_club_id: null, place_text: null, note: null, participants: [] },
      fake({ data: 5 }).c)).toMatchObject({ ok: false, code: "unknown" });
    expect(await saveHours([], fake(new Error("Network request failed")).c)).toMatchObject({ ok: false, code: "network" });
  });
});
