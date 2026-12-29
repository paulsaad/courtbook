/**
 * B3 profile pictures in the app. Who may see whose picture is the database's rule (0101 can_see_player_photo, with its
 * own suites: visibility matrix, block, 30 days, cancelled game, hide, evidence, deletion). These tests check that the
 * app only asks, shows initials whenever the answer is "none", never keeps a picture past its version, handles every
 * upload answer, and shows avatars only where they belong.
 */
// The upload path itself stays qualified for activation: these tests run with uploads ON (0.9.0 ships them OFF,
// photoUploadsOff.test.tsx).
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockRpc = jest.fn();
jest.mock("../lib/photoSwitch", () => ({ ...jest.requireActual("../lib/photoSwitch"), cameraInBinary: () => false }));   // the library flow; the camera sheet: photoCrop.test
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
const mockViewer = { id: "me" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockViewer.id ? { status: "signed-in", session: { user: { id: mockViewer.id } } } : { status: "signed-out" }) }));

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { byteaToBase64, MAX_UPLOAD, PHOTO_TEXT, unavailableKind, uploadPhoto, type RemoveDeps, type UploadDeps } from "../lib/playerPhoto";
import { PHOTO_REPORT, PLAYER_REPORT_REASONS, REPORT_REASONS, reportArgs } from "../lib/safety";
import { Avatar } from "../components/Avatar";
import { ProfilePhotoActions } from "../components/ProfilePhoto";

const file = { uri: "file:///p.jpg", type: "image/jpeg", size: 200_000 };
const deps = (o: Partial<UploadDeps> = {}): UploadDeps & { send: jest.Mock; session: jest.Mock } => ({
  online: () => true, session: jest.fn(async () => ({ userId: "me", token: "tok" })), server: "https://staging.example",
  send: jest.fn(async () => ({ status: 200, body: { version: 42 } })), ...o,
}) as never;
const removeDeps = (o: Partial<RemoveDeps> = {}): RemoveDeps & { remove: jest.Mock; session: jest.Mock } => ({
  online: () => true, session: jest.fn(async () => ({ userId: "me", token: "tok-me" })), server: "https://staging.example",
  remove: jest.fn(async () => ({ status: 200, body: { removed: true } })), ...o,
}) as never;
const wrap = (children: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
beforeEach(() => { jest.clearAllMocks(); mockViewer.id = "me"; });

describe("uploading", () => {
  it("sends the prepared photo to the website's route with the player's bearer token; returns the new version", async () => {
    const d = deps();
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: true, version: 42, state: "approved" });
    expect(d.send).toHaveBeenCalledWith("https://staging.example/api/player-photo", "tok", file);
  });
  it("offline: nothing is sent", async () => {
    const d = deps({ online: () => false });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.offline });
    expect(d.send).not.toHaveBeenCalled();
  });
  it("larger than the server accepts: refused on the phone, nothing sent", async () => {
    const d = deps();
    await expect(uploadPhoto({ ...file, size: MAX_UPLOAD + 1 }, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.tooLarge });
    expect(d.send).not.toHaveBeenCalled();
  });
  it("no session: nothing sent", async () => {
    const d = deps({ session: jest.fn(async () => null) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.signedOut });
    expect(d.send).not.toHaveBeenCalled();
  });
  // Main's contract, docs/profile-photo/API.md (#189)
  it.each([
    [400, PHOTO_TEXT.noFile], [401, PHOTO_TEXT.signedOut], [403, PHOTO_TEXT.closed], [413, PHOTO_TEXT.tooLarge],
    [415, PHOTO_TEXT.notImage], [429, PHOTO_TEXT.tooMany], [500, PHOTO_TEXT.failed], [502, PHOTO_TEXT.failed],
    // 5 Dec review: a 503 without one of the contract's sentences is "couldn't check", no longer "paused"
    [503, PHOTO_TEXT.screeningUnavailable],
  ])("the route answers %i → %s (sent once, never retried)", async (status, message) => {
    const d = deps({ send: jest.fn(async () => ({ status, body: null })) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message });
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it.each([403, 429])("%i: the server's own sentence is shown (contract)", async (status) => {
    const d = deps({ send: jest.fn(async () => ({ status, body: { error: "Your account is suspended, so you cannot change your photo." } })) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: "Your account is suspended, so you cannot change your photo." });
  });
  // #254 contract (5 Dec review): three different 503s, each with its own sentence; none is "unconfirmed" or retried
  it.each([
    ["uploads paused", "New photos are paused for now. Your current photo hasn't changed. Please try again later.", "paused"],
    ["screening unavailable", "We couldn't check this photo. Please try again later. Your current photo hasn't changed.", "screening_unavailable"],
    ["daily screening capacity reached", "Photo uploads are busy today. Please try again tomorrow. Your current photo hasn't changed.", "daily_cap"],
  ])("503 %s: its own sentence, shown as sent", async (_what, error, kind) => {
    const d = deps({ send: jest.fn(async () => ({ status: 503, body: { error } })) });
    const r = await uploadPhoto(file, d, "me");
    expect(r).toEqual({ ok: false, message: error });
    expect(unavailableKind(error)).toBe(kind);
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it("503 with an unknown body (a gateway page): 'couldn't check', never 'paused'", async () => {
    for (const body of [null, "<html>Service Unavailable</html>", { error: "Service Unavailable" }]) {
      const d = deps({ send: jest.fn(async () => ({ status: 503, body })) });
      await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.screeningUnavailable });
    }
  });
  it("403 'accept the photo rules first' is told apart from a closed account", async () => {
    const rules = deps({ send: jest.fn(async () => ({ status: 403, body: { error: "Please accept the photo rules first." } })) });
    await expect(uploadPhoto(file, rules, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.rulesRequired, rulesRequired: true });
    const closed = deps({ send: jest.fn(async () => ({ status: 403, body: { error: "Your account is suspended, so you cannot change your photo." } })) });
    await expect(uploadPhoto(file, closed, "me")).resolves.not.toHaveProperty("rulesRequired");
  });
  it("503 uploads paused (0111 recovery switch): the fixed sentence, the current photo unchanged; not 'unconfirmed', not retried", async () => {
    const d = deps({ send: jest.fn(async () => ({ status: 503, body: { error: "New photos are paused for now. Your current photo hasn't changed. Please try again later." } })) });
    const r = await uploadPhoto(file, d, "me");
    expect(r).toEqual({ ok: false, message: PHOTO_TEXT.paused });
    expect(r).not.toHaveProperty("uncertain");
    expect(PHOTO_TEXT.paused).toBe("New photos are paused for now. Your current photo hasn't changed. Please try again later.");
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it.each([422, 409])("%i (automatic screening, #222): the server's neutral sentence, never 'couldn't be saved… Try again'; sent once", async (status) => {
    const said = status === 422 ? "This photo can't be used. Choose another one." : "Your photo was removed while this one was being checked. Please upload it again.";
    const d = deps({ send: jest.fn(async () => ({ status, body: { error: said } })) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: said });
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it.each([422, 409])("%i with no sentence: the neutral fallback, not the retry message", async (status) => {
    const d = deps({ send: jest.fn(async () => ({ status, body: null })) });
    const r = await uploadPhoto(file, d, "me");
    expect(r).toEqual({ ok: false, message: "This photo can't be used. Your current photo hasn't changed." });
    expect(r).not.toHaveProperty("uncertain");
  });
  it("the unreadable-image text never mentions HEIC (the server accepts JPEG, PNG, WebP; the phone sends JPEG)", () => {
    expect(PHOTO_TEXT.notImage).toBe("We can't open that photo. Try another one.");
    expect(PHOTO_TEXT.notImage).not.toMatch(/HEIC/);
  });
  it("sent but no answer (network): NOT 'failed' — it may be stored; uncertain, not retried", async () => {
    const d = deps({ send: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true });
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it("200 without a readable version: stored but unreadable answer → uncertain", async () => {
    const d = deps({ send: jest.fn(async () => ({ status: 200, body: {} })) });
    await expect(uploadPhoto(file, d, "me")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true });
  });
});

describe("reading", () => {
  it("PostgREST bytea → base64", () => {
    expect(byteaToBase64("\\x4d616e")).toBe("TWFu");
    expect(byteaToBase64("\\x4d61")).toBe("TWE=");
    expect(byteaToBase64("\\x4d")).toBe("TQ==");
    expect(byteaToBase64("not bytea")).toBeNull();
  });
  it("no version (no photo, or not visible): initials, and the database is not even asked", async () => {
    await render(wrap(<Avatar id="p1" name="Rana Khoury" version={undefined} />));
    expect(screen.getByText("RK", { includeHiddenElements: true })).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it("a visible photo: read once for its version, as the signed-in player, and shown", async () => {
    mockRpc.mockResolvedValue({ data: [{ image: "\\x4d616e", version: 7 }], error: null });
    await render(wrap(<Avatar id="p1" name="Rana" version={7} />));
    expect(await screen.findByTestId("avatar-photo-p1", { includeHiddenElements: true })).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "p1" });
  });
  it("the database says none (blocked, 30 days over, account closing): initials", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await render(wrap(<Avatar id="p1" name="Rana" version={7} />));
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByTestId("avatar-photo-p1", { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText("R", { includeHiddenElements: true })).toBeTruthy();
  });
  it("a replaced photo is never shown from an older version", async () => {
    mockRpc.mockResolvedValue({ data: [{ image: "\\x4d616e", version: 8 }], error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={qc}><Avatar id="p1" name="Rana" version={7} /></QueryClientProvider>);
    await waitFor(() => expect(qc.getQueryState(["photo", "me", "p1", 7])?.status).toBe("success"));   // the answer is in, not pending
    await act(() => new Promise((r) => setTimeout(r, 50)));                                     // and the screen has drawn it (React Query notifies on a timer)
    expect(screen.queryByTestId("avatar-photo-p1", { includeHiddenElements: true })).toBeNull();
  });
  it("protected pictures are kept in memory only, never written to the image disk cache", () => {
    for (const f of ["components/Avatar.tsx", "components/ProfilePhoto.tsx"]) {
      const src = readFileSync(join(__dirname, "..", f), "utf8");
      const images = src.match(/<Image\b[^>]*>/g) ?? [];
      expect(images.length).toBeGreaterThan(0);
      for (const tag of images) expect(tag).toContain('cachePolicy="memory"');
    }
  });
  it("screen readers skip the picture: the name is always written beside it", async () => {
    await render(wrap(<Avatar id="p1" name="Rana" version={undefined} />));
    const box = screen.getByTestId("avatar-p1", { includeHiddenElements: true });
    expect(box.props.accessible).toBe(false);
    expect(box.props.importantForAccessibility).toBe("no-hide-descendants");
  });
});

describe("Profile: add, change, remove", () => {
  const mine = (v: number | null) => mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo_version" ? { data: v, error: null } : fn === "my_photo" ? { data: [{ state: v == null ? "none" : "approved", approved_version: v, pending_version: null, declined_version: null, declined_at: null }], error: null } : { data: null, error: null }));

  it("no photo: 'Add photo' only; no explanatory paragraph (device test 5 Dec: minimal sheet; 18 Dec wording)", async () => {
    mine(null);
    await render(wrap(<ProfilePhotoActions userId="me" pick={jest.fn()} deps={deps} />));
    expect(await screen.findByText(PHOTO_TEXT.add)).toBeTruthy();
    expect(screen.queryByText(PHOTO_TEXT.remove)).toBeNull();
    for (const t of [PHOTO_TEXT.whoChecked, PHOTO_TEXT.who, PHOTO_TEXT.rules]) expect(screen.queryByText(t)).toBeNull();
  });
  it("the picker cancelled: nothing sent, nothing said", async () => {
    mine(null);
    const d = deps();
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => null} deps={() => d} />));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    expect(d.send).not.toHaveBeenCalled();
    expect(screen.queryByTestId("photo-problem")).toBeNull();
  });
  it("an upload that fails: the reason, and the previous photo stays", async () => {
    mine(5);
    const d = deps({ send: jest.fn(async () => ({ status: 429, body: {} })) });
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={() => d} />));
    await fireEvent.press(await screen.findByText(PHOTO_TEXT.change));
    expect(await screen.findByText(PHOTO_TEXT.tooMany)).toBeTruthy();
    expect(screen.getByText(PHOTO_TEXT.remove)).toBeTruthy();
  });
  it("a replacement refused by screening (422): the approved photo stays (Change and Remove), the refusal sentence, version read again", async () => {
    mine(5);
    const d = deps({ send: jest.fn(async () => ({ status: 422, body: { error: "This photo can't be used." } })) });
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={() => d} />));
    await fireEvent.press(await screen.findByText(PHOTO_TEXT.change));
    expect(await screen.findByText("This photo can't be used.")).toBeTruthy();   // the server's sentence (one source with the website)
    expect(screen.getByText(PHOTO_TEXT.change)).toBeTruthy();
    expect(screen.getByText(PHOTO_TEXT.remove)).toBeTruthy();
    expect(screen.queryByText(PHOTO_TEXT.saved)).toBeNull();
    expect(screen.queryByText(PHOTO_TEXT.pending)).toBeNull();
    await waitFor(() => expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length).toBeGreaterThan(1));
  });
  it("a removal that fails: said so, the photo is still offered as mine (Remove stays)", async () => {
    mine(5);
    const { Alert } = require("react-native");
    const spy = jest.spyOn(Alert, "alert").mockImplementation((...a: unknown[]) => { (a[2] as { text: string; onPress?: () => void }[] | undefined)?.find((b) => b.text === PHOTO_TEXT.remove)?.onPress?.(); });
    const remove = jest.fn(async () => ({ status: 500, body: {} }));
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={deps} removeDeps={() => ({ ...deps(), remove })} />));
    await fireEvent.press(await screen.findByText(PHOTO_TEXT.remove));
    expect(await screen.findByText(PHOTO_TEXT.removeFailed)).toBeTruthy();
    expect(screen.getByText(PHOTO_TEXT.remove)).toBeTruthy();
    expect(remove).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
  it("an upload with no answer: 'not confirmed', and my version is read again from the server (no retry)", async () => {
    mine(5);
    const d = deps({ send: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={() => d} />));
    await fireEvent.press(await screen.findByText(PHOTO_TEXT.change));
    expect(await screen.findByText(PHOTO_TEXT.unconfirmed)).toBeTruthy();
    await waitFor(() => expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length).toBeGreaterThan(1));   // the state is read again (0111 server)
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it("an answer that arrives after another account signed in says nothing to that account", async () => {
    mine(null);
    let answer: (v: { status: number; body: unknown }) => void = () => {};
    const d = deps({ send: jest.fn(() => new Promise((res) => { answer = res; })) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = await render(<QueryClientProvider client={qc}><ProfilePhotoActions userId="me" pick={async () => file} deps={() => d} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await view.rerender(<QueryClientProvider client={qc}><ProfilePhotoActions userId="someone-else" pick={async () => file} deps={() => d} /></QueryClientProvider>);
    await act(async () => { answer({ status: 429, body: { error: "too many" } }); });
    expect(screen.queryByText("too many")).toBeNull();
    expect(screen.queryByTestId("photo-problem")).toBeNull();
  });
  it("a photo that can't be prepared on the phone: its own message, nothing sent", async () => {
    mine(null);
    const d = deps();
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => { throw new Error("decode"); }} deps={() => d} />));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    expect(await screen.findByText(PHOTO_TEXT.prepareFailed)).toBeTruthy();
    expect(d.send).not.toHaveBeenCalled();
  });
  it("an upload that works: saved, and my version is read again", async () => {
    mine(null);
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={deps} />));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    expect(await screen.findByText(PHOTO_TEXT.saved)).toBeTruthy();
    await waitFor(() => expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length).toBeGreaterThan(1));   // the state is read again (0111 server)
  });
  it("remove asks first; Cancel removes nothing; Remove removes my photo with my own token", async () => {
    mine(5);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const rd = removeDeps();
    await render(wrap(<ProfilePhotoActions userId="me" pick={jest.fn()} deps={deps} removeDeps={() => rd} />));
    await fireEvent.press(await screen.findByTestId("photo-remove"));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => unknown }[];
    expect(alert.mock.calls[0][0]).toBe(PHOTO_TEXT.removeTitle);
    expect(rd.remove).not.toHaveBeenCalled();
    await act(async () => { await buttons.find((b) => b.text === PHOTO_TEXT.remove)!.onPress!(); });
    expect(rd.remove).toHaveBeenCalledTimes(1);
    expect(rd.remove).toHaveBeenCalledWith("https://staging.example/api/player-photo", "tok-me");
    expect(await screen.findByText(PHOTO_TEXT.removed)).toBeTruthy();
    alert.mockRestore();
  });
});

describe("reporting a picture", () => {
  it("a player report offers 'Inappropriate profile photo'; messages and games do not", () => {
    expect(PLAYER_REPORT_REASONS.map((r) => r.key)).toContain("photo");
    expect(REPORT_REASONS.map((r) => r.key as string)).not.toContain("photo");
    expect(PHOTO_REPORT.label).toBe("Inappropriate profile photo");
  });
  it("sent as 'inappropriate' with the note saying it's the photo (the server copies the photo as evidence)", () => {
    expect(reportArgs("photo", "")).toEqual({ reason: "inappropriate", note: "Profile photo." });
    expect(reportArgs("photo", " nudity ")).toEqual({ reason: "inappropriate", note: "Profile photo. nudity" });
    expect(reportArgs("photo", "x".repeat(600)).note.length).toBe(500);
    expect(reportArgs("spam", "hi")).toEqual({ reason: "spam", note: "hi" });
  });
});

describe("where pictures appear (B3 scope)", () => {
  const ROOT = join(__dirname, "..");
  const sources = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
    const p = join(dir, f);
    return statSync(join(ROOT, p)).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
  it("Avatar in a game's players and requests, the game chat, and (s12 0160, Main) the coach list and the lesson chat; photo reads only in the photo module", () => {
    const users = ["app", "components", "lib"].flatMap(sources).filter((p) => /from ["'](\.\.?\/)+(components\/)?Avatar["']/.test(readFileSync(join(ROOT, p), "utf8")));
    // Paul 26 Dec (A8): the coach page shows the same photo the coach list already received (coach_search, the server's
    // rules); it reads nothing new (the cached list), so the scope is the coach list's
    expect(users.sort()).toEqual(["app/chat/[id].tsx", "app/coaches/[id].tsx", "app/coaches/index.tsx", "app/lesson-chat/[id].tsx", "components/game/GameDetailView.tsx"]);
    const readers = ["app", "components", "lib"].flatMap(sources).filter((p) => /["'](player_photo|match_photo_versions|my_photo_version)["']/.test(readFileSync(join(ROOT, p), "utf8")));
    expect(readers.sort()).toEqual(["lib/crash.ts", "lib/playerPhoto.ts"]);
  });
  it("the system library picker (no library permission), images only; the camera only behind cameraInBinary (18 Dec)", () => {
    const src = readFileSync(join(ROOT, "lib/photoPicker.ts"), "utf8");
    expect(src).toContain("launchImageLibraryAsync");
    expect(src).not.toMatch(/requestMediaLibraryPermissions/);
    expect(src).toMatch(/mediaTypes: \["images"\]/);
    // the camera is reached only from the sheet's camera button, which exists only where the binary has the camera
    const sheet = readFileSync(join(ROOT, "components/ProfilePhoto.tsx"), "utf8");
    expect(sheet).toMatch(/const withCamera = hasCamera \?\? cameraInBinary\(\);/);
    expect(sheet).toMatch(/\{withCamera \? <Button[^>]*onPress=\{\(\) => void choose\("camera"\)\}/);
    expect((sheet.match(/takePhoto/g) ?? []).length).toBe(2);   // imported once, called once (inside choose("camera"))
  });
});
