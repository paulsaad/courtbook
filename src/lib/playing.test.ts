// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

let dismissAnswer: { error: { message: string } | null } | "throw" = { error: null };
/** set_playing_areas: "ok", "refuse" (too_many_areas), or "lost" (saved on the server, but the answer is lost) */
let areasAnswer: "ok" | "refuse" | "lost" = "ok";
let serverAreas: unknown[] = [];
let prefsReads = 0;
/** The next n reads of the account's areas get no answer. */
let failReads = 0;
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (fn: string, args?: unknown) => {
      if (fn === "my_playing_prefs") { prefsReads++; if (failReads > 0) { failReads--; return { data: null, error: { message: "TypeError: Failed to fetch" } }; } return { data: { asked: false, areas: serverAreas, last: null }, error: null }; }
      if (fn === "set_playing_areas") {
        if (areasAnswer === "refuse") return { data: null, error: { message: "too_many_areas" } };
        serverAreas = (args as { p_areas: unknown[] }).p_areas.map((a) => ({ ...(a as object), label: "Batroun" }));
        if (areasAnswer === "lost") return { data: null, error: { message: "TypeError: Failed to fetch" } };
        return { data: { asked: true, areas: serverAreas, last: null }, error: null };
      }
      if (fn === "dismiss_areas_question") { if (dismissAnswer === "throw") throw new Error("network"); return { data: null, ...dismissAnswer }; }
      throw new Error(fn);
    },
  }),
}));
const { usePlaying } = await import("./playing");

beforeEach(() => { dismissAnswer = { error: null }; areasAnswer = "ok"; serverAreas = []; prefsReads = 0; failReads = 0; });

describe("saving areas when the answer is lost (2 Dec, as the app)", () => {
  it("saved on the server but no answer: throws no_answer (never 'failed'), and the areas are re-read", async () => {
    const { result } = renderHook(() => usePlaying(true));
    await waitFor(() => expect(result.current.prefs).not.toBeNull());
    areasAnswer = "lost";
    let err: unknown = null;
    await act(async () => { try { await result.current.saveAreas([{ governorate: "north", district: null, town: null }]); } catch (e) { err = e; } });
    expect((err as Error).message).toBe("no_answer");
    await waitFor(() => expect(result.current.prefs?.areas.length).toBe(1));   // the screen ends showing what is saved
    expect(prefsReads).toBe(2);
  });
  it("no answer AND the re-read fails: the areas shown stay, and reconnecting re-reads them", async () => {
    serverAreas = [{ governorate: "north", district: null, town: null, label: "North" }];
    const { result } = renderHook(() => usePlaying(true));
    await waitFor(() => expect(result.current.prefs?.areas.length).toBe(1));
    areasAnswer = "lost"; failReads = 1;
    let err: unknown = null;
    await act(async () => { try { await result.current.saveAreas([{ governorate: "north", district: null, town: null }, { governorate: "akkar", district: null, town: null }]); } catch (e) { err = e; } });
    expect((err as Error).message).toBe("no_answer");
    await waitFor(() => expect(prefsReads).toBe(2));
    expect(result.current.available).toBe(true);
    expect(result.current.prefs?.areas.length).toBe(1);        // what was shown stays
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(result.current.prefs?.areas.length).toBe(2));   // the server did save both
    expect(prefsReads).toBe(3);
  });
  it("a refusal keeps its reason and needs no re-read", async () => {
    const { result } = renderHook(() => usePlaying(true));
    await waitFor(() => expect(result.current.prefs).not.toBeNull());
    areasAnswer = "refuse";
    let err: unknown = null;
    await act(async () => { try { await result.current.saveAreas([{ governorate: "north", district: null, town: null }]); } catch (e) { err = e; } });
    expect((err as Error).message).toBe("too_many_areas");
    expect(prefsReads).toBe(1);
  });
});

describe("'Not now' on the website (M14 review C)", () => {
  it("saved: the question is marked answered", async () => {
    const { result } = renderHook(() => usePlaying(true));
    await waitFor(() => expect(result.current.prefs?.asked).toBe(false));
    await act(async () => { await result.current.dismissQuestion(); });
    expect(result.current.prefs?.asked).toBe(true);
  });
  for (const [label, answer, code] of [
    ["refused by the database (closed account)", { error: { message: "account_closed" } }, "account_closed"],
    ["any other failure", { error: { message: "JWT expired: something" } }, "failed"],
    ["no answer (network error)", "throw", "no_answer"],
  ] as const) {
    it(`${label}: throws, and the question is NOT marked answered`, async () => {
      dismissAnswer = answer;
      const { result } = renderHook(() => usePlaying(true));
      await waitFor(() => expect(result.current.prefs?.asked).toBe(false));
      let err: unknown = null;
      await act(async () => { try { await result.current.dismissQuestion(); } catch (e) { err = e; } });
      expect((err as Error).message).toBe(code);
      expect(result.current.prefs?.asked).toBe(false);
    });
  }
});
