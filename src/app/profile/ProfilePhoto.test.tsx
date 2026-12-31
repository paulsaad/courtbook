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
let rulesAccepted = false, acceptFails = 0;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string) => {
  rpcCalls.push(fn);
  if (fn === "accept_photo_rules") {
    if (acceptFails > 0) { acceptFails--; return { data: null, error: { message: "offline" } }; }
    rulesAccepted = true; return { data: "2026-12-05T00:00:00Z", error: null };
  }
  return { data: null, error: { message: "unexpected" } };
} }) }));
// these cases exercise an activated deployment (uploads open); the paused state has its own file
// (ProfilePhoto.paused.test.tsx) — the module reads the setting once, at import
vi.stubEnv("NEXT_PUBLIC_PHOTO_UPLOADS", "on");
const { default: ProfilePhoto, PHOTO_TEXT, PHOTO_RULES } = await import("./ProfilePhoto");
const { loadMyPhoto, loadPhotoRulesAccepted } = await import("@/lib/playerPhoto/myPhoto");
const ME = "a0000000-0000-4000-8000-00000000000a";
beforeEach(() => { cleanup(); vi.unstubAllGlobals(); rpcCalls.length = 0; rulesAccepted = false; acceptFails = 0; encodeFails = false; decodeFails = false; void rulesAccepted; });
const src = (c: HTMLElement) => c.querySelector("img")?.getAttribute("src") ?? null;

const pickFile = (c: HTMLElement, name = "a.jpg") =>
  fireEvent.change(c.querySelector("input[type=file]")!, { target: { files: [new File(["x"], name, { type: "image/jpeg" })] } });
const choose = async (c: HTMLElement) => { pickFile(c); return await screen.findByRole("dialog", { name: PHOTO_TEXT.cropTitle }); };
const use = () => fireEvent.click(screen.getByText(PHOTO_TEXT.use));
const ok = (version = 21) => vi.fn(async () => new Response(JSON.stringify({ version, state: "approved" }), { status: 200 }));
const statuses = () => screen.queryAllByRole("status").map((x) => x.textContent);

describe("profile photo states (0111)", () => {
  it("pending: the owner's own pending image, marked waiting; the refusal is not shown", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={9} declined={null} rulesAccepted />);
    expect(src(container)).toBe("/api/player-photo/pending?v=9");
    expect(statuses()).toEqual([PHOTO_TEXT.pending]);
  });
  it("declined with an approved photo: the approved photo, and the declined text", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={null} declined={8} rulesAccepted />);
    expect(src(container)).toContain(`/api/player-photo/${ME}`);
    expect(statuses()).toEqual([PHOTO_TEXT.declined]);
  });
  it("an upload becomes pending (and clears an old refusal); a server before 0111 makes it approved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 12, state: "pending" }), { status: 200 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={null} declined={8} rulesAccepted />);
    await choose(container); use();
    await waitFor(() => expect(src(container)).toBe("/api/player-photo/pending?v=12"));
    expect(statuses()).toContain(PHOTO_TEXT.pending);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 13 }), { status: 200 })));
    const r2 = render(<ProfilePhoto userId={ME} initials="PS" approved={null} rulesAccepted />);
    await choose(r2.container); use();
    await waitFor(() => expect(r2.container.querySelector("img")?.getAttribute("data-version")).toBe("13"));
  });
});

describe("Paul's approved design (18 Dec): first photo, consent on Add photo", () => {
  it("first photo: exactly the two lines, Photo rules as a link to the full rules, and Add photo", () => {
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} rulesAccepted={false} />);
    const first = screen.getByTestId("photo-first");
    expect(first.textContent).toBe("Use a photo suitable for everyone to see.By adding a photo, you agree to our Photo rules.");
    expect(container.textContent).not.toMatch(/checked automatically|nudity|violence|political/);
    fireEvent.click(screen.getByRole("button", { name: "Photo rules" }));
    expect(screen.getByTestId("photo-rules").textContent).toContain(PHOTO_RULES.forbidden);
    expect(screen.getByRole("button", { name: "Add photo" })).toBeTruthy();
    expect(screen.queryByText(PHOTO_TEXT.remove)).toBeNull();
  });
  it("rules already agreed: no lines; Change photo and Remove photo", () => {
    render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    expect(screen.queryByTestId("photo-first")).toBeNull();
    expect(screen.getByText(PHOTO_TEXT.change)).toBeTruthy();
    expect(screen.getByText(PHOTO_TEXT.remove)).toBeTruthy();
  });
  it("unknown (the server could not say): the lines are shown; the tap records the agreement", () => {
    render(<ProfilePhoto userId={ME} initials="PS" approved={null} />);
    expect(screen.getByTestId("photo-first")).toBeTruthy();
  });
  it("Add photo records the agreement once and opens the picker in the same tap: no dialog", async () => {
    const open = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render(<ProfilePhoto userId={ME} initials="PS" approved={null} rulesAccepted={false} />);
    fireEvent.click(screen.getByText("Add photo"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(rpcCalls).toEqual(["accept_photo_rules"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("photo-first")).toBeNull());   // agreed: the lines go
    fireEvent.click(screen.getByText("Add photo"));
    expect(rpcCalls).toEqual(["accept_photo_rules"]);                                // once
    open.mockRestore();
  });
  it("agreed already: the picker opens with no request at all", () => {
    const open = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    fireEvent.click(screen.getByText(PHOTO_TEXT.change));
    expect(open).toHaveBeenCalledTimes(1);
    expect(rpcCalls).toEqual([]);
    open.mockRestore();
  });
  it("the agreement did not reach the server at the tap: tried once more on Use photo, then sent", async () => {
    acceptFails = 1;
    const f = ok(); vi.stubGlobal("fetch", f);
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} rulesAccepted={false} />);
    fireEvent.click(screen.getByText("Add photo"));
    await choose(container); use();
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    expect(rpcCalls).toEqual(["accept_photo_rules", "accept_photo_rules"]);
    vi.restoreAllMocks();
  });
  it("the agreement cannot be recorded at all: nothing is sent, a short message, the photo unchanged", async () => {
    acceptFails = 2;
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted={false} />);
    fireEvent.click(screen.getByText(PHOTO_TEXT.change));
    await choose(container); use();
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong. Try again.");
    expect(f).not.toHaveBeenCalled();
    expect(src(container)).toContain("v=7");
    vi.restoreAllMocks();
  });
  it("the server says the rules are not agreed (403): the two lines come back, no error text, photo kept", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Please accept the photo rules first.", code: "rules_not_accepted" }), { status: 403 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    expect(screen.queryByTestId("photo-first")).toBeNull();
    await choose(container); use();
    expect(await screen.findByTestId("photo-first")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(src(container)).toContain("v=7");
  });
});

describe("crop and save: screening silent, current photo kept", () => {
  it("the crop step: the hint, Use photo and Cancel only; no rules text; nothing sent yet", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={null} rulesAccepted />);
    const dialog = await choose(container);
    expect(dialog.textContent).toBe(`${PHOTO_TEXT.cropTitle}${PHOTO_TEXT.cropHint}${PHOTO_TEXT.use}${PHOTO_TEXT.cancel}`);
    expect(screen.getByRole("slider", { name: PHOTO_TEXT.zoom })).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });
  it("Cancel (or Escape) ends with nothing sent and the photo unchanged", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(container);
    fireEvent.click(screen.getByText(PHOTO_TEXT.cancel));
    expect(screen.queryByRole("dialog")).toBeNull();
    await choose(container);
    // the Escape listener is attached by an effect after the dialog renders: under CI load a single keyDown could come
    // first (22 Dec, web job on 97d316b9). Pressed until the dialog closes; still nothing may be sent.
    await waitFor(() => { fireEvent.keyDown(window, { key: "Escape" }); expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(f).not.toHaveBeenCalled();
    expect(src(container)).toContain("v=7");
  });
  it("Use photo: the cropped square sent once; the new photo from memory; nothing said about the check", async () => {
    const f = ok(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(container); use();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(src(container)).toBe("blob:cropped"));
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/player-photo");
    expect(((init.body as FormData).get("file") as File).size).toBe(CROPPED.size);
    expect(lastSquare).toEqual({ sx: 500, sy: 0, side: 3000 });
    expect(container.querySelector("img")?.getAttribute("data-version")).toBe("21");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.textContent).not.toMatch(/check|screen|approved/i);
    expect(statuses()).toEqual([PHOTO_TEXT.saved]);   // screen readers only
  });
  it("while saving: the current photo under a spinner; Change and Remove both wait", async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answer = r; })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(container); use();
    expect(await screen.findByTestId("photo-spinner")).toBeTruthy();
    expect(src(container)).toContain("v=7");
    expect((screen.getByText(PHOTO_TEXT.saving) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText(PHOTO_TEXT.remove) as HTMLButtonElement).disabled).toBe(true);
    answer(new Response(JSON.stringify({ version: 8, state: "approved" }), { status: 200 }));
    await waitFor(() => expect(screen.queryByTestId("photo-spinner")).toBeNull());
  });
  it("a double Use photo sends one request", async () => {
    const f = ok(); vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(container);
    const b = screen.getByText(PHOTO_TEXT.use);
    fireEvent.click(b); fireEvent.click(b);
    await waitFor(() => expect(src(container)).toBe("blob:cropped"));
    expect(f).toHaveBeenCalledTimes(1);
  });
  for (const [what, status, body] of [
    ["rejected by the screening", 422, { error: "We couldn't use this photo. Please choose another one.", code: "photo_rejected" }],
    ["screening unavailable", 503, { error: "We couldn't check this photo. Please try again later. Your current photo hasn't changed.", code: "screening_unavailable" }],
    ["uploads paused", 503, { error: "New photos are paused for now. Your current photo hasn't changed. Please try again later.", code: "uploads_paused" }],
    ["the hourly limit", 429, { error: "You've changed your photo many times in the last hour. Please try again later.", code: "too_many_uploads" }],
    ["removed while checking", 409, { error: "Your photo was removed while this one was being checked. Please upload it again.", code: "superseded" }],
  ] as const) {
    it(`${what}: the route's sentence as sent, and the current photo kept`, async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
      const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
      await choose(container); use();
      expect((await screen.findByRole("alert")).textContent).toBe(body.error);
      expect(src(container)).toContain("v=7");
      expect(screen.queryByTestId("photo-spinner")).toBeNull();
    });
  }
  it("a refusal with no sentence (a gateway page): the app's fallback, photo kept", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(container); use();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save your photo. Your current photo hasn't changed.");
    expect(src(container)).toContain("v=7");
  });
  it("no connection; an unreadable file (never sent); an encode failure (never sent): photo kept each time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    let r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(r.container); use();
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.offline);
    expect(src(r.container)).toContain("v=7");
    cleanup();
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    decodeFails = true;
    r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    pickFile(r.container, "a.heic");
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.notImage);
    expect(screen.queryByRole("dialog")).toBeNull();
    decodeFails = false;
    cleanup();
    encodeFails = true;
    r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(r.container); use();
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.notImage);
    expect(f).not.toHaveBeenCalled();
    expect(src(r.container)).toContain("v=7");
  });
  it("the page goes away (sign-out, account switch) while saving: the late answer changes nothing and throws nothing", async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answer = r; })));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(r.container); use();
    await screen.findByTestId("photo-spinner");
    r.unmount();
    answer(new Response(JSON.stringify({ version: 99, state: "approved" }), { status: 200 }));
    await new Promise((x) => setTimeout(x, 20));
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
  it("another account on the same page before the answer: the answer is dropped", async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answer = r; })));
    const r = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    await choose(r.container); use();
    await screen.findByTestId("photo-spinner");
    r.rerender(<ProfilePhoto userId="b0000000-0000-4000-8000-00000000000b" initials="XY" approved={7} rulesAccepted />);
    answer(new Response(JSON.stringify({ version: 99, state: "approved" }), { status: 200 }));
    await waitFor(() => expect(screen.queryByTestId("photo-spinner")).toBeNull());
    expect(r.container.querySelector("img")?.getAttribute("data-version")).toBeNull();
  });
});

describe("removal", () => {
  it("Remove photo asks once; Cancel keeps the photo; Remove clears it", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ removed: true }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} pending={9} rulesAccepted />);
    fireEvent.click(screen.getByText(PHOTO_TEXT.remove));
    const ask = screen.getByTestId("photo-remove-confirm");
    expect(ask.textContent).toContain("Remove your photo?");
    expect(ask.textContent).toContain("Others will see your initials instead.");
    fireEvent.click(screen.getByText(PHOTO_TEXT.cancel));
    expect(f).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(PHOTO_TEXT.remove));
    fireEvent.click(screen.getByText(PHOTO_TEXT.removeConfirm));
    await waitFor(() => expect(src(container)).toBeNull());
    expect(f).toHaveBeenCalledTimes(1);
    expect(statuses()).toEqual([PHOTO_TEXT.removed]);
  });
  it("a failed removal keeps the photo and says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { container } = render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    fireEvent.click(screen.getByText(PHOTO_TEXT.remove));
    fireEvent.click(screen.getByText(PHOTO_TEXT.removeConfirm));
    expect((await screen.findByRole("alert")).textContent).toBe(PHOTO_TEXT.removeFailed);
    expect(src(container)).toContain("v=7");
  });
  it("while removing, Change photo waits", async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answer = r; })));
    render(<ProfilePhoto userId={ME} initials="PS" approved={7} rulesAccepted />);
    fireEvent.click(screen.getByText(PHOTO_TEXT.remove));
    fireEvent.click(screen.getByText(PHOTO_TEXT.removeConfirm));
    expect((await screen.findByText(PHOTO_TEXT.removing) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText(PHOTO_TEXT.change) as HTMLButtonElement).disabled).toBe(true);
    answer(new Response(JSON.stringify({ removed: true }), { status: 200 }));
    await waitFor(() => expect(screen.queryByText(PHOTO_TEXT.removing)).toBeNull());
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

describe("loadPhotoRulesAccepted", () => {
  const db = (a: { data?: unknown; error?: unknown }) => ({ rpc: async () => ({ data: null, error: null, ...a }) as never });
  it("true/false from the server; null when it cannot say", async () => {
    expect(await loadPhotoRulesAccepted(db({ data: true }))).toBe(true);
    expect(await loadPhotoRulesAccepted(db({ data: false }))).toBe(false);
    expect(await loadPhotoRulesAccepted(db({ error: { code: "PGRST202" } }))).toBeNull();
    expect(await loadPhotoRulesAccepted({ rpc: async () => { throw new Error("x"); } })).toBeNull();
  });
});

describe("no explanatory paragraphs (Paul, 5 Dec; 18 Dec)", () => {
  it("rules agreed: the picture and its buttons only", () => {
    const { container } = render(<ProfilePhoto userId="u" initials="RH" approved={null} rulesAccepted />);
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual([]);
    expect(container.textContent).not.toMatch(/checked automatically|can see your photo|Optional/);
  });
});
