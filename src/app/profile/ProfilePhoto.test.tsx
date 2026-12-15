// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

vi.mock("@/lib/playerPhoto/shrink", () => ({ UPLOAD_MAX: 4 * 1024 * 1024, shrinkForUpload: async (f: File) => f }));
// #222: the rules agreement asks the server (photo_rules_accepted) and records it there (accept_photo_rules)
const rpcCalls: string[] = [];
let rulesAccepted = false;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string) => {
  rpcCalls.push(fn);
  if (fn === "photo_rules_accepted") return { data: rulesAccepted, error: null };
  if (fn === "accept_photo_rules") { rulesAccepted = true; return { data: "2026-12-05T00:00:00Z", error: null }; }
  return { data: null, error: { message: "unexpected" } };
} }) }));
// these cases exercise an activated deployment (uploads open); the paused state has its own file
// (ProfilePhoto.paused.test.tsx) — the module reads the setting once, at import
vi.stubEnv("NEXT_PUBLIC_PHOTO_UPLOADS", "on");
const { default: ProfilePhoto, PHOTO_TEXT, PHOTO_RULES } = await import("./ProfilePhoto");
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

describe("#222: the one-time photo rules before the first upload", () => {
  beforeEach(() => { rpcCalls.length = 0; rulesAccepted = false; });
  const picker = () => vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});

  it("not yet accepted: Add a photo shows the rules; the file picker opens only after I agree, recorded on the server", async () => {
    const open = picker();
    render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.click(screen.getByText("Add a photo"));
    const dialog = await screen.findByRole("dialog", { name: PHOTO_RULES.title });
    expect(dialog.textContent).toContain(PHOTO_RULES.forbidden);
    expect(dialog.textContent).toContain("political propaganda");
    expect(dialog.textContent).toContain("can't catch everything");
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(PHOTO_RULES.agree));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(rpcCalls).toEqual(["photo_rules_accepted", "accept_photo_rules"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    open.mockRestore();
  });

  it("already accepted: the picker opens at once, no rules shown", async () => {
    rulesAccepted = true;
    const open = picker();
    render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.click(screen.getByText("Add a photo"));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    open.mockRestore();
  });

  it("the server refuses for missing rules (403): the rules are shown, no error text", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Please accept the photo rules first." }), { status: 403 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    expect(await screen.findByRole("dialog", { name: PHOTO_RULES.title })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an accepted upload is shown at once as the photo (automatic screening: no waiting state)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 21, state: "approved" }), { status: 200 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(src(container)).toContain("v=21"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a refused photo keeps the current one and says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "We couldn't use this photo. Please choose another one." }), { status: 422 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    expect((await screen.findByRole("alert")).textContent).toBe("We couldn't use this photo. Please choose another one.");
    expect(src(container)).toContain("v=7");
  });
});

describe("no explanatory paragraphs (Paul, 5 Dec)", () => {
  it("the photo picker shows the picture and its buttons only; no explanation under them", () => {
    const { container } = render(<ProfilePhoto userId="u" initials="RH" approved={null} />);
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual([]);
    expect(container.textContent).not.toMatch(/checked automatically|can see your photo|Optional/);
  });
});
