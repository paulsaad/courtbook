// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// the browser steps (decode, canvas encode) are not in jsdom: a 4000×3000 photo, and the encoded square recorded
let decodeFails = false, encodeFails = false, lastSquare: unknown = null;
const CROPPED = new Blob([new Uint8Array(90_000)], { type: "image/jpeg" });
vi.mock("@/lib/playerPhoto/crop", async (orig) => ({
  ...(await orig<typeof import("@/lib/playerPhoto/crop")>()),
  decodePhoto: async () => (decodeFails ? null : { source: {} as CanvasImageSource, width: 4000, height: 3000, close: () => {} }),
  encodeSquare: async (_d: unknown, s: unknown) => { lastSquare = s; return encodeFails ? null : CROPPED; },
}));
URL.createObjectURL = () => "blob:cropped";
URL.revokeObjectURL = () => {};
HTMLCanvasElement.prototype.getContext = (() => null) as never;
// #222: the rules agreement is recorded on the server (accept_photo_rules); 18 Dec: on Save, never asked before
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
    const pick = async (c: HTMLElement) => {
      fireEvent.change(c.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
      fireEvent.click(await screen.findByText(PHOTO_TEXT.save));
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 12, state: "pending" }), { status: 200 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={null} declined={8} />);
    await pick(container);
    await waitFor(() => expect(src(container)).toBe("/api/player-photo/pending?v=12"));
    expect(screen.getAllByRole("status").map((x) => x.textContent)).toContain(PHOTO_TEXT.pending);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 13 }), { status: 200 })));
    const r2 = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    await pick(r2.container);
    await waitFor(() => expect(r2.container.querySelector("img")?.getAttribute("data-version")).toBe("13"));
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

describe("photo UX (18 Dec): choose → crop → save; rules agreed on Save; screening silent", () => {
  beforeEach(() => { rpcCalls.length = 0; rulesAccepted = false; encodeFails = false; });
  const choose = async (container: HTMLElement) => {
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    return await screen.findByRole("dialog", { name: PHOTO_TEXT.cropTitle });
  };
  const ok = (version = 21) => vi.fn(async () => new Response(JSON.stringify({ version, state: "approved" }), { status: 200 }));

  it("Add a photo opens the file picker at once: no request, no rules dialog, no explanation", () => {
    const open = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    fireEvent.click(screen.getByText("Add a photo"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(rpcCalls).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    open.mockRestore();
  });

  it("the crop step: one line of rules, the full rules on request, Save and Cancel; nothing sent yet", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    const dialog = await choose(container);
    expect(dialog.textContent).toContain("No nudity or sexual content, violence, hate or political content.");
    expect(dialog.textContent).not.toContain("checked automatically");
    expect(screen.queryByTestId("photo-rules")).toBeNull();
    fireEvent.click(screen.getByText(PHOTO_TEXT.rulesLink));
    expect(screen.getByTestId("photo-rules").textContent).toContain(PHOTO_RULES.forbidden);
    expect(screen.getByRole("slider", { name: PHOTO_TEXT.zoom })).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
    expect(rpcCalls).toEqual([]);
  });

  it("Cancel (or Escape) ends with nothing sent and the photo unchanged", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.cancel));
    expect(screen.queryByRole("dialog")).toBeNull();
    await choose(container);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(src(container)).toContain("v=7");
  });

  it("Save: agreement recorded with the first save, the cropped square sent once, the new photo shown from memory", async () => {
    const f = ok(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(src(container)).toBe("blob:cropped"));
    expect(rpcCalls).toEqual(["accept_photo_rules"]);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/player-photo");
    expect(((init.body as FormData).get("file") as File).size).toBe(CROPPED.size);
    expect(lastSquare).toEqual({ sx: 500, sy: 0, side: 3000 });   // the centred square of a 4000×3000 photo
    expect(container.querySelector("img")?.getAttribute("data-version")).toBe("21");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("status").map((x) => x.textContent)).toContain(PHOTO_TEXT.saved);
    // a second save in the same visit does not ask again
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(rpcCalls).toEqual(["accept_photo_rules"]);
  });

  it("while saving: the current photo stays, with a spinner; the buttons wait", async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answer = r; })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    expect(await screen.findByTestId("photo-spinner")).toBeTruthy();
    expect(src(container)).toContain("v=7");
    expect((screen.getByText(PHOTO_TEXT.saving) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Remove") as HTMLButtonElement).disabled).toBe(true);
    answer(new Response(JSON.stringify({ version: 8, state: "approved" }), { status: 200 }));
    await waitFor(() => expect(screen.queryByTestId("photo-spinner")).toBeNull());
  });

  for (const [what, status, body] of [
    ["rejected by the screening", 422, { error: "We couldn't use this photo. Please choose another one.", code: "photo_rejected" }],
    ["screening unavailable", 503, { error: "We couldn't check this photo. Please try again later. Your current photo hasn't changed.", code: "screening_unavailable" }],
    ["uploads paused", 503, { error: "New photos are paused for now. Your current photo hasn't changed. Please try again later.", code: "uploads_paused" }],
    ["the hourly limit", 429, { error: "You've changed your photo many times in the last hour. Please try again later.", code: "too_many_uploads" }],
  ] as const) {
    it(`${what}: the server's sentence, and the current photo kept`, async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
      const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
      await choose(container);
      fireEvent.click(screen.getByText(PHOTO_TEXT.save));
      expect((await screen.findByRole("alert")).textContent).toBe(body.error);
      expect(src(container)).toContain("v=7");
      expect(screen.queryByTestId("photo-spinner")).toBeNull();
    });
  }

  it("the server says the rules are not agreed: a short failure, photo kept, and the next save agrees again", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "Please accept the photo rules first.", code: "rules_not_accepted" }), { status: 403 }));
    vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.failed);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(rpcCalls).toEqual(["accept_photo_rules", "accept_photo_rules"]);
    expect(src(container)).toContain("v=7");
  });

  it("no connection: photo kept; a file the browser cannot read: never sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.offline);
    expect(src(container)).toContain("v=7");
    cleanup();
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    decodeFails = true;
    const r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    fireEvent.change(r.container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.heic")] } });
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.unreadable);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(f).not.toHaveBeenCalled();
    decodeFails = false;
  });

  it("the browser cannot encode the crop: nothing sent, photo kept", async () => {
    encodeFails = true;
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.save));
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.prepareFailed);
    expect(f).not.toHaveBeenCalled();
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
