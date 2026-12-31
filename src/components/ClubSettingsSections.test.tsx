// @vitest-environment jsdom
// 17 Dec (Paul): club settings save section by section. Each section has its own saving indicator, a Save sends only that
// section's changes, and unsaved changes in the other sections stay on the page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const calls: Array<[string, Record<string, unknown>]> = [];
let pending: ((v: { data: unknown; error: { message: string } | null }) => void) | null = null;
let hold = false;
let rpcError: { message: string } | null = null;
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push([`rpc:${fn}`, args]);
      if (hold) return new Promise((res) => { pending = res; });
      return Promise.resolve({ data: null, error: rpcError });
    },
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      b.update = (v: Record<string, unknown>) => { calls.push([`update:${t}`, v]); return b; };
      b.insert = (v: Record<string, unknown>) => { calls.push([`insert:${t}`, v]); return b; };
      b.delete = () => b; b.eq = () => b; b.select = () => b; b.order = () => b;
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
      return b;
    },
  }),
}));
const ClubSettings = (await import("./ClubSettings")).default;

const club = { id: "c", name: "Club", slug: "club", active: false, service_fee_usd: 1, open_time: "08:00:00", close_time: "23:00:00", slot_minutes: 30,
  min_booking_minutes: 60, max_booking_minutes: 180, cancel_cutoff_hours: 6, hold_minutes: 10, booking_window_days: 14,
  location_url: "https://maps.example/old", town_id: null, lat: null, lng: null };
const court = { id: "k1", name: "Padel 1", sport: "padel", surface: null, sort: 1, active: true };
const view = () => render(<ClubSettings club={club as never} courts={[court] as never} rules={[]} staff={[]} coaches={[]} isAdmin={false} backHref="/"
  areas={[]} sports={[{ code: "padel", name_en: "Padel" } as never]} town={null} media={[]} readiness={null} />);
const sectionOf = (heading: string) => screen.getByRole("heading", { name: heading }).closest("section") as HTMLElement;
// 0157: Location and Hours each have their own database call, which keeps the OTHER section as the database holds it
const settingsCalls = () => calls.filter(([k]) => k === "rpc:set_club_location" || k === "rpc:set_club_hours" || k === "rpc:update_club_settings");
const hoursCalls = () => calls.filter(([k]) => k === "rpc:set_club_hours").map(([, a]) => a);
const locationCalls = () => calls.filter(([k]) => k === "rpc:set_club_location").map(([, a]) => a);

beforeEach(() => { calls.length = 0; hold = false; pending = null; rpcError = null; refresh.mockClear(); });
afterEach(cleanup);

describe("club settings: each section saves on its own", () => {
  it("Save in Hours sends the hours only (set_club_hours, no location field at all), never the location still being edited", async () => {
    view();
    fireEvent.change(within(sectionOf("Location")).getByLabelText("Map link"), { target: { value: "https://maps.example/new" } });
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "15" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save hours and rules" })); });
    expect(settingsCalls()).toHaveLength(1);
    expect(hoursCalls()[0]).toMatchObject({ p_club: "c", p_hold: 15, p_open: "08:00", p_close: "23:00" });
    expect(Object.keys(hoursCalls()[0]).filter((k) => /location|town|lat|lng/.test(k))).toEqual([]);
    // the unsaved location edit is still there, and that section says so
    expect((within(sectionOf("Location")).getByLabelText("Map link") as HTMLInputElement).value).toBe("https://maps.example/new");
    expect(within(sectionOf("Location")).getByText("Unsaved changes in this section.")).toBeTruthy();
    // only Hours says Saved
    expect(within(sectionOf("Hours and booking rules")).getByText("Saved.")).toBeTruthy();
    expect(within(sectionOf("Location")).queryByText("Saved.")).toBeNull();
  });

  it("then Save in Location sends the location only (set_club_location, no hours field at all)", async () => {
    view();
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "15" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save hours and rules" })); });
    fireEvent.change(within(sectionOf("Location")).getByLabelText("Map link"), { target: { value: "https://maps.example/new" } });
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "20" } });   // not saved
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save location" })); });
    expect(locationCalls()[0]).toMatchObject({ p_club: "c", p_location: "https://maps.example/new", p_town: null, p_lat: null, p_lng: null });
    expect(Object.keys(locationCalls()[0]).filter((k) => /open|close|slot|min|max|cutoff|hold|window/.test(k))).toEqual([]);
    expect((within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)") as HTMLInputElement).value).toBe("20");
    expect(within(sectionOf("Hours and booking rules")).getByText("Unsaved changes in this section.")).toBeTruthy();
  });

  it("each section shows its own Saving…; Location stays usable while Hours saves (the database serialises the two); other sections too", async () => {
    hold = true;
    view();
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "15" } });
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Save hours and rules" })); });
    const hours = sectionOf("Hours and booking rules");
    expect(within(hours).getByRole("button", { name: "Saving…" })).toBeTruthy();
    expect(within(hours).getByRole("status").textContent).toBe("Saving…");
    expect(within(sectionOf("Location")).queryByText("Saving…")).toBeNull();
    // Location is not blocked (set_club_location and set_club_hours each lock the club row and write only their own
    // columns, so they cannot overwrite each other); Courts are not blocked
    expect((within(sectionOf("Location")).getByRole("button", { name: "Save location" }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(sectionOf("Courts")).getByRole("button", { name: "Add court" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { pending?.({ data: null, error: null }); });
    expect(within(hours).getByText("Saved.")).toBeTruthy();
    expect((within(sectionOf("Location")).getByRole("button", { name: "Save location" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a refusal is shown in its own section only, and nothing is marked saved", async () => {
    rpcError = { message: "bad_hours" };
    view();
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "15" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save hours and rules" })); });
    expect(within(sectionOf("Hours and booking rules")).getByRole("alert")).toBeTruthy();
    expect(within(sectionOf("Location")).queryByRole("alert")).toBeNull();
    expect(within(sectionOf("Hours and booking rules")).queryByText("Saved.")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    // the value typed stays, to fix and save again
    expect((within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)") as HTMLInputElement).value).toBe("15");
  });

  it("saving another section (a court) keeps the hours and location being edited, and sends none of them", async () => {
    view();
    fireEvent.change(within(sectionOf("Location")).getByLabelText("Map link"), { target: { value: "https://maps.example/new" } });
    fireEvent.change(within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)"), { target: { value: "15" } });
    fireEvent.change(within(sectionOf("Courts")).getByLabelText("Court name"), { target: { value: "Padel 2" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add court" })); });
    expect(calls.find(([k]) => k === "insert:courts")?.[1]).toMatchObject({ name: "Padel 2" });
    expect(settingsCalls()).toHaveLength(0);
    expect(calls.some(([k]) => k === "rpc:update_club_settings")).toBe(false);
    expect(within(sectionOf("Courts")).getByText("Saved.")).toBeTruthy();
    expect((within(sectionOf("Location")).getByLabelText("Map link") as HTMLInputElement).value).toBe("https://maps.example/new");
    expect((within(sectionOf("Hours and booking rules")).getByLabelText("Payment hold (minutes)") as HTMLInputElement).value).toBe("15");
    expect(within(sectionOf("Hours and booking rules")).queryByText("Saved.")).toBeNull();
  });
});
