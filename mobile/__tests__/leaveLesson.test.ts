/** Coach parity (22 Dec): a player leaves an upcoming lesson from My lessons, as on the website (leave_lesson). */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { leaveLesson } from "../lib/coach/contract";

type Call = { fn: string; args: unknown };
function client(answer: { data?: unknown; error?: { message: string } | null }) {
  const calls: Call[] = [];
  return { calls, c: { rpc: (fn: string, args: unknown) => { calls.push({ fn, args }); return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }); } } };
}

describe("leaveLesson", () => {
  it("calls leave_lesson with the lesson id only", async () => {
    const k = client({});
    const r = await leaveLesson("L1", k.c as never);
    expect(r.ok).toBe(true);
    expect(k.calls).toEqual([{ fn: "leave_lesson", args: { p_lesson: "L1" } }]);
  });
  it("a lesson that is over is refused in words, not a code", async () => {
    const k = client({ error: { message: "lesson_past" } });
    const r = await leaveLesson("L1", k.c as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.text).toBe("This lesson is over: only attendance and payments can change.");
  });
  it("someone else's lesson reads as no longer available", async () => {
    const k = client({ error: { message: "not_found" } });
    const r = await leaveLesson("L1", k.c as never);
    if (!r.ok) expect(r.text).toBe("This is no longer available.");
    expect(r.ok).toBe(false);
  });
});
