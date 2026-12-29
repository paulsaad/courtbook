/**
 * WS11 club-management parity (Aux, 24 Dec), on existing functions only, as the website uses them:
 *  G3 cancelled bookings in the List (desk_cancelled_bookings, 0125: any staff of the club; no phone, no money);
 *  G5 "What players will be offered" in Settings (club_setup_preview, 0138: manager and owner).
 * Permission, failure and Arabic coverage.
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => mockStore.get(k) ?? null, setItem: jest.fn(), getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("expo-updates", () => ({ channel: null, reloadAsync: jest.fn() }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react-native";
import { mergeCancelled } from "../lib/desk/dayList";
import { previewSummary, PREVIEW_PROBLEM } from "../lib/desk/setup";
import type { DeskBooking, PreviewRow } from "../lib/desk/types";
import { offers } from "../lib/desk/access";

const active = (id: string, status = "confirmed"): DeskBooking => ({ id, court_id: "c1", player_id: "p", guest_name: null, guest_phone: "+96170000000", start_at: "2026-12-24T10:00:00Z", end_at: "2026-12-24T11:00:00Z", status, source: "app", price_usd: 20, fee_usd: null, hold_expires_at: null, cancelled_at: null } as DeskBooking);

describe("G3 cancelled bookings in the List", () => {
  it("merged after the active ones, marked cancelled, with no phone or money; a row already present is not doubled", () => {
    const rows = mergeCancelled([active("a"), active("b")], [
      { id: "b", court_id: "c1", guest_name: null, start_at: "2026-12-24T10:00:00Z", end_at: "2026-12-24T11:00:00Z", cancelled_at: "2026-12-23T09:00:00Z" },
      { id: "x", court_id: "c2", guest_name: "Walk-in (test)", start_at: "2026-12-24T12:00:00Z", end_at: "2026-12-24T13:00:00Z", cancelled_at: "2026-12-23T09:00:00Z" },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "x"]);
    const x = rows[2];
    expect(x).toMatchObject({ status: "cancelled", guest_phone: null, price_usd: null, fee_usd: null, player_id: null, guest_name: "Walk-in (test)" });
  });
  it("the live source calls desk_cancelled_bookings with the day's bounds; the sample answers the same shape", async () => {
    const src = readFileSync(join(__dirname, "../lib/desk/source.ts"), "utf8");
    expect(src).toContain('db.rpc("desk_cancelled_bookings", { p_club: clubId, p_from: fromIso, p_to: toIso })');
    const cal = readFileSync(join(__dirname, "../app/desk/(ws)/calendar.tsx"), "utf8");
    expect(cal).toContain('enabled: !!c && view === "list", queryFn: () => d.source.cancelledDay(club.club_id, from, to)');
    expect(cal).toContain('testID="day-list-cancelled-unread"');   // a failed read says so; active rows are kept
  });
  it("every staff role may read it (the database: is_staff_of), as on the website", () => {
    const cal = readFileSync(join(__dirname, "../app/desk/(ws)/calendar.tsx"), "utf8");
    const line = cal.split("\n").find((l) => l.includes("cancelledDay("))!;
    expect(line).not.toMatch(/offers\(/);
  });
});

describe("G5 what players will be offered", () => {
  const row = (o: Partial<PreviewRow>): PreviewRow => ({ day: "2026-12-25", court_id: "c1", court: "Padel 1", free_starts: 4, first_start: "2026-12-25T07:00:00Z", first_price: 20, problem: null, ...o });
  it("a problem row (the server's own refusal) → not bookable, in words", () => {
    expect(previewSummary([{ ...row({}), day: null, court_id: null, court: null, free_starts: 0, first_start: null, first_price: null, problem: "no_price_rule" }]))
      .toEqual({ kind: "problem", text: `Not bookable yet: ${PREVIEW_PROBLEM.no_price_rule}.` });
    expect(previewSummary([row({ problem: "something_new" })])).toEqual({ kind: "problem", text: "Not bookable yet: a setting needs attention." });
  });
  it("only rows with free starts AND a price count (as the website); none → says so", () => {
    expect(previewSummary([row({ free_starts: 0 }), row({ first_price: null })])).toEqual({ kind: "none" });
    const s = previewSummary([row({}), row({ court: "Padel 2", free_starts: 2 }), row({ free_starts: 0 })]);
    expect(s).toMatchObject({ kind: "ok", total: 6 });
    if (s.kind === "ok") expect(s.rows).toHaveLength(2);
  });
  it("manager and owner only (club_setup_preview is rank ≥ 2), the receptionist never asks", () => {
    expect(offers("manager", "settings_edit")).toBe(true);
    expect(offers("owner", "settings_edit")).toBe(true);
    expect(offers("receptionist", "settings_edit")).toBe(false);
    const st = readFileSync(join(__dirname, "../app/desk/settings.tsx"), "utf8");
    expect(st).toContain('const pv = useQuery({ queryKey: deskKey(d, "setup-preview"), enabled: manager,');
  });
  it("the card: total, rows, failure and 'not on this server' states", async () => {
    const { PlayerPreview } = require("../components/desk/PlayerPreview");
    await render(<PlayerPreview loading={false} tz="Asia/Beirut" read={{ kind: "ok", origin: "server", value: [row({})] }} />);
    expect(screen.getByTestId("setup-preview-total").props.children).toBe("4 free start times in the next 3 days");
    expect(screen.getAllByTestId("setup-preview-row")).toHaveLength(1);
    await render(<PlayerPreview loading={false} tz="Asia/Beirut" read={{ kind: "error", message: "x" }} />);
    expect(screen.getByTestId("setup-preview-unread")).toBeTruthy();
    await render(<PlayerPreview loading={false} tz="Asia/Beirut" read={{ kind: "unavailable", reason: "missing" }} />);
    expect(screen.getByTestId("setup-preview-unread").props.children).toBe("This check isn't available on this server yet.");
  });
});

describe("Arabic", () => {
  it("the preview and cancelled texts are Arabic, numbers and prices left to right", () => {
    mockStore.set("matchslot.language.v1", "ar");
    let i18n!: typeof import("../lib/i18n");
    let setup!: typeof import("../lib/desk/setup");
    jest.isolateModules(() => { i18n = require("../lib/i18n"); setup = require("../lib/desk/setup"); });
    const prob = setup.previewSummary([{ day: null, court_id: null, court: null, free_starts: 0, first_start: null, first_price: null, problem: "no_price_rule" }]);
    expect(prob.kind === "problem" && i18n.tr(prob.text)).not.toMatch(/[A-Za-z]{2,}/);
    const { tr, trParts, ltr } = i18n;
    for (const s of ["What players will be offered", "4 free start times in the next 3 days", "Couldn't read this day's cancelled bookings. Pull down to try again."])
      expect(tr(s).replace(/MatchSlot/g, "")).not.toMatch(/[A-Za-z]{2,}/);
    const line = trParts([tr("Thu, 25 Dec"), ltr("Padel 1"), "4 free", "first 09:00", ltr("$20")]);
    expect(line.replace(/\u2066[^\u2069]*\u2069/g, "")).not.toMatch(/[A-Za-z]{2,}/);
    expect(line).toContain("\u2066$20\u2069");
  });
});
