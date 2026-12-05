// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

vi.mock("@/lib/playerPhoto/shrink", () => ({ UPLOAD_MAX: 4 * 1024 * 1024, shrinkForUpload: async (f: File) => f }));
const { default: ProfilePhoto, PHOTO_TEXT } = await import("./ProfilePhoto");
const { loadMyPhoto } = await import("@/lib/playerPhoto/myPhoto");
const ME = "a0000000-0000-4000-8000-00000000000a";
beforeEach(() => { cleanup(); vi.unstubAllGlobals(); });
const src = (c: HTMLElement) => c.querySelector("img")?.getAttribute("src") ?? null;

describe("profile photo states (0111)", () => {
  it("pending: the owner's own pending image, marked waiting; the refusal is not shown", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={9} declined={null} />);
    expect(src(container)).toBe("/api/player-photo/pending?v=9");
    expect(screen.getByRole("status").textContent).toBe(PHOTO_TEXT.pending);
  });
  it("declined with an approved photo: the approved photo, and the declined text", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={null} declined={8} />);
    expect(src(container)).toContain(`/api/player-photo/${ME}`);
    expect(screen.getByRole("status").textContent).toBe(PHOTO_TEXT.declined);
  });
  it("none: initials and Add a photo; no Remove", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    expect(src(container)).toBeNull();
    expect(screen.getByText("Add a photo")).toBeTruthy();
    expect(screen.queryByText("Remove")).toBeNull();
  });
  it("an upload becomes pending (and clears an old refusal); a server before 0111 makes it approved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 12, state: "pending" }), { status: 200 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={null} declined={8} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(src(container)).toBe("/api/player-photo/pending?v=12"));
    expect(screen.getByRole("status").textContent).toBe(PHOTO_TEXT.pending);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 13 }), { status: 200 })));
    const r2 = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.change(r2.container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(src(r2.container)).toContain("v=13"));
    expect(src(r2.container)).not.toContain("pending");
  });
  it("removal clears approved, pending and the refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ removed: true }), { status: 200 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={9} />);
    fireEvent.click(screen.getByText("Remove"));
    await waitFor(() => expect(src(container)).toBeNull());
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("loadMyPhoto", () => {
  const db = (answers: Record<string, { data?: unknown; error?: { code?: string; message?: string } | null }>) =>
    ({ rpc: async (fn: string) => ({ data: null, error: null, ...(answers[fn] ?? {}) }) });
  it("0111: maps the state; declined only when the state says so", async () => {
    expect(await loadMyPhoto(db({ my_photo: { data: [{ state: "pending", approved_version: 7, pending_version: 9, declined_version: null }] } })))
      .toEqual({ approved: 7, pending: 9, declined: null });
    expect(await loadMyPhoto(db({ my_photo: { data: [{ state: "declined", approved_version: null, pending_version: null, declined_version: 8 }] } })))
      .toEqual({ approved: null, pending: null, declined: 8 });
  });
  it("no row (suspended or closing): no photo", async () => {
    expect(await loadMyPhoto(db({ my_photo: { data: [] } }))).toEqual({ approved: null, pending: null, declined: null });
  });
  it("before 0111: the approved version from my_photo_version", async () => {
    expect(await loadMyPhoto(db({ my_photo: { error: { code: "PGRST202", message: "Could not find the function public.my_photo" } }, my_photo_version: { data: 5 } })))
      .toEqual({ approved: 5, pending: null, declined: null });
  });
  it("a real failure, or no photo schema: no photo controls (null), never a guessed state", async () => {
    expect(await loadMyPhoto(db({ my_photo: { error: { code: "08006", message: "connection lost" } } }))).toBeNull();
    expect(await loadMyPhoto(db({ my_photo: { error: { code: "PGRST202", message: "x" } }, my_photo_version: { error: { code: "PGRST202", message: "x" } } }))).toBeNull();
  });
});
