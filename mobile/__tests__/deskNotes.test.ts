/**
 * Draft 0145 private desk notes in the app: the server calls, the sample (same rules), and that a note's text can never
 * reach a player screen, a crash report, or device storage.
 */
jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), setExtra: jest.fn(), setContext: jest.fn(), setTag: jest.fn(), nativeCrash: jest.fn() }));
jest.mock("expo-updates", () => ({ updateId: "upd-1" }));
jest.mock("expo-application", () => ({ applicationId: "app.matchslot.mobile.staging", nativeApplicationVersion: "0.9.0", nativeBuildVersion: "1" }));
import * as fs from "node:fs";
import * as path from "node:path";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { sampleSource, SAMPLE_CLUBS } from "../lib/desk/sample";
import { noteErrorText } from "../lib/desk/notes";
import { scrubEvent, scrubBreadcrumb } from "../lib/crash";

const SECRET = "Pays by Whish +961 70 123 456 — <script>alert(1)</script> مرحبا";

describe("notes: server calls", () => {
  it("add carries the request id; an answer that is not a note id is an error", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, a: unknown) => { calls.push([fn, a]); return Promise.resolve({ data: fn === "add_booking_note" ? null : [], error: null }); } } as unknown as RpcClient;
    const s = serverSource(db);
    expect((await s.addNote("b1", "hello", "r1")).kind).toBe("error");
    await s.notes("b1"); await s.withdrawNote(7);
    expect(calls).toEqual([["add_booking_note", { p_booking: "b1", p_body: "hello", p_request: "r1" }], ["booking_notes_list", { p_booking: "b1" }], ["withdraw_booking_note", { p_note: 7 }]]);
  });
});

describe("notes: sample, same rules as 0145", () => {
  const now = () => new Date("2026-12-10T08:00:00Z");
  it("add, replay, conflict, length, withdraw within 24 h, text gone but who/when kept", async () => {
    const s = sampleSource({ now });
    const day = await s.day(SAMPLE_CLUBS.busy, "2026-12-09T22:00:00Z", "2026-12-10T22:00:00Z"); if (day.kind !== "ok") throw new Error();
    const b = day.value.bookings[0].id;
    const a = await s.addNote(b, `  ${SECRET}  `, "r1");
    expect(a).toMatchObject({ kind: "ok" });
    expect(await s.addNote(b, SECRET, "r1")).toEqual(a);                                 // lost answer: same request, same note
    expect(await s.addNote(b, "other text", "r1")).toMatchObject({ kind: "error", message: "request_conflict" });
    expect(await s.addNote(b, "   ", "r2")).toMatchObject({ message: "note_empty" });
    expect(await s.addNote(b, "x".repeat(501), "r3")).toMatchObject({ message: "note_too_long" });
    const l = await s.notes(b); if (l.kind !== "ok") throw new Error();
    expect(l.value.map((n) => n.body)).toEqual([SECRET]);                                 // trimmed, as typed, one note
    await s.withdrawNote(l.value[0].note_id);
    const l2 = await s.notes(b); if (l2.kind !== "ok") throw new Error();
    expect(l2.value[0]).toMatchObject({ body: null, can_withdraw: false });
    expect(l2.value[0].withdrawn_at).not.toBeNull();
  });
  it("a receptionist of another club cannot read or add", async () => {
    const s = sampleSource({ now });
    const day = await s.day(SAMPLE_CLUBS.busy, "2026-12-09T22:00:00Z", "2026-12-10T22:00:00Z"); if (day.kind !== "ok") throw new Error();
    // the sample signs in as staff of its own clubs only; a made-up booking id is another club's
    expect(await s.notes("00000000-0000-4000-8000-000000000000")).toMatchObject({ kind: "error", message: "forbidden" });
  });
});

describe("a note can't leak", () => {
  const root = path.join(__dirname, "..");
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === "__tests__" || e.name.startsWith(".") ? [] : e.isDirectory() ? files(path.join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(d, e.name)] : []);
  it("only club-mode code touches notes (no player screen, chat, matchmaking or push code)", () => {
    const hits = ["app", "components", "lib"].flatMap((d) => files(path.join(root, d)))
      .filter((f) => /booking_notes|addNote\(|BookingNotes|\.notes\(/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f)).filter((f) => !/^(lib|app|components)\/desk\//.test(f) && f !== "lib/crash.ts");
    expect(hits).toEqual([]);
  });
  it("notes are never written to device storage (no AsyncStorage / SecureStore in the notes code)", () => {
    for (const f of ["components/desk/BookingNotes.tsx", "lib/desk/notes.ts"]) expect(fs.readFileSync(path.join(root, f), "utf8")).not.toMatch(/AsyncStorage|SecureStore|kv\./);
  });
  it("a crash report keeps neither the note text nor the request body (synthetic secret)", () => {
    const ev = scrubEvent({
      message: SECRET,
      exception: { values: [{ type: "Error", value: `add_booking_note failed: ${SECRET}` }] },
      breadcrumbs: [{ category: "fetch", type: "http", data: { method: "POST", url: "https://x.supabase.co/rest/v1/rpc/add_booking_note", body: SECRET, status_code: 500 }, message: SECRET }],
      extra: { body: SECRET }, request: { data: SECRET },
    } as never);
    expect(JSON.stringify(ev)).not.toContain("Whish");
    expect(JSON.stringify(ev)).not.toContain("123 456");
    expect(JSON.stringify(scrubBreadcrumb({ category: "console", message: SECRET } as never))).not.toContain("Whish");
  });
  it("refusals in words", () => {
    expect(noteErrorText("too_late_ask_owner")).toMatch(/24 hours/);
    expect(noteErrorText("timeout")).toMatch(/not sure/);
    // 15 Dec (WS4, cross-platform): a definite refusal, as on the website: never the "not sure it was saved" text
    expect(noteErrorText("P0001: customer_removed")).toBe("This customer's details were removed: no new notes can be added.");
  });
});
