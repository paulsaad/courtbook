/**
 * B3 profile pictures in the app. Who may see whose picture is the database's rule (0101 can_see_player_photo, with its
 * own suites: visibility matrix, block, 30 days, cancelled game, hide, evidence, deletion). These tests check that the
 * app only asks, shows initials whenever the answer is "none", never keeps a picture past its version, handles every
 * upload answer, and shows avatars only where they belong.
 */
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging" }));

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { byteaToBase64, MAX_UPLOAD, PHOTO_TEXT, uploadPhoto, type UploadDeps } from "../lib/playerPhoto";
import { PHOTO_REPORT, PLAYER_REPORT_REASONS, REPORT_REASONS, reportArgs } from "../lib/safety";
import { Avatar } from "../components/Avatar";
import { ProfilePhotoActions } from "../components/ProfilePhoto";

const file = { uri: "file:///p.jpg", type: "image/jpeg", size: 200_000 };
const deps = (o: Partial<UploadDeps> = {}): UploadDeps & { send: jest.Mock } => ({
  online: () => true, token: async () => "tok", server: "https://staging.example",
  send: jest.fn(async () => ({ status: 200, body: { version: 42 } })), ...o,
}) as never;
const wrap = (children: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
beforeEach(() => { jest.clearAllMocks(); });

describe("uploading", () => {
  it("sends the prepared photo to the website's route with the player's bearer token; returns the new version", async () => {
    const d = deps();
    await expect(uploadPhoto(file, d)).resolves.toEqual({ ok: true, version: 42 });
    expect(d.send).toHaveBeenCalledWith("https://staging.example/api/player-photo", "tok", file);
  });
  it("offline: nothing is sent", async () => {
    const d = deps({ online: () => false });
    await expect(uploadPhoto(file, d)).resolves.toEqual({ ok: false, message: PHOTO_TEXT.offline });
    expect(d.send).not.toHaveBeenCalled();
  });
  it("larger than the server accepts: refused on the phone, nothing sent", async () => {
    const d = deps();
    await expect(uploadPhoto({ ...file, size: MAX_UPLOAD + 1 }, d)).resolves.toEqual({ ok: false, message: PHOTO_TEXT.tooLarge });
    expect(d.send).not.toHaveBeenCalled();
  });
  it("no session: nothing sent", async () => {
    const d = deps({ token: async () => null });
    await expect(uploadPhoto(file, d)).resolves.toEqual({ ok: false, message: PHOTO_TEXT.signedOut });
    expect(d.send).not.toHaveBeenCalled();
  });
  it.each([
    [401, PHOTO_TEXT.signedOut], [403, PHOTO_TEXT.closed], [413, PHOTO_TEXT.tooLarge], [415, PHOTO_TEXT.notImage],
    [429, PHOTO_TEXT.tooMany], [500, PHOTO_TEXT.failed], [200, PHOTO_TEXT.failed],   // 200 without a version: not a success
  ])("the route answers %i → %s (sent once, never retried)", async (status, message) => {
    const d = deps({ send: jest.fn(async () => ({ status, body: status === 200 ? {} : { error: "x" } })) });
    await expect(uploadPhoto(file, d)).resolves.toEqual({ ok: false, message });
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it("no answer (network): failed, previous photo unchanged", async () => {
    const d = deps({ send: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await expect(uploadPhoto(file, d)).resolves.toEqual({ ok: false, message: PHOTO_TEXT.failed });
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
    await waitFor(() => expect(qc.getQueryState(["photo", "p1", 7])?.status).toBe("success"));   // the answer is in, not pending
    await act(() => new Promise((r) => setTimeout(r, 50)));                                     // and the screen has drawn it (React Query notifies on a timer)
    expect(screen.queryByTestId("avatar-photo-p1", { includeHiddenElements: true })).toBeNull();
  });
  it("screen readers skip the picture: the name is always written beside it", async () => {
    await render(wrap(<Avatar id="p1" name="Rana" version={undefined} />));
    const box = screen.getByTestId("avatar-p1", { includeHiddenElements: true });
    expect(box.props.accessible).toBe(false);
    expect(box.props.importantForAccessibility).toBe("no-hide-descendants");
  });
});

describe("Profile: add, change, remove", () => {
  const mine = (v: number | null) => mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo_version" ? { data: v, error: null } : { data: null, error: null }));

  it("no photo: 'Add photo', and who can see it", async () => {
    mine(null);
    await render(wrap(<ProfilePhotoActions userId="me" pick={jest.fn()} deps={deps} />));
    expect(await screen.findByText(PHOTO_TEXT.add)).toBeTruthy();
    expect(screen.queryByText(PHOTO_TEXT.remove)).toBeNull();
    expect(screen.getByText(PHOTO_TEXT.who)).toBeTruthy();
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
  it("an upload that works: saved, and my version is read again", async () => {
    mine(null);
    await render(wrap(<ProfilePhotoActions userId="me" pick={async () => file} deps={deps} />));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    expect(await screen.findByText(PHOTO_TEXT.saved)).toBeTruthy();
    await waitFor(() => expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo_version").length).toBeGreaterThan(1));
  });
  it("remove asks first; Cancel removes nothing; Remove removes", async () => {
    mine(5);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const remove = jest.fn(async () => ({ ok: true }));
    await render(wrap(<ProfilePhotoActions userId="me" pick={jest.fn()} deps={deps} remove={remove} />));
    await fireEvent.press(await screen.findByTestId("photo-remove"));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => unknown }[];
    expect(alert.mock.calls[0][0]).toBe(PHOTO_TEXT.removeTitle);
    expect(remove).not.toHaveBeenCalled();
    await buttons.find((b) => b.text === PHOTO_TEXT.remove)!.onPress!();
    expect(remove).toHaveBeenCalledTimes(1);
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
  it("Avatar only in a game's players and requests, and the game chat; photo reads only in the photo module", () => {
    const users = ["app", "components", "lib"].flatMap(sources).filter((p) => /from ["'](\.\.?\/)+(components\/)?Avatar["']/.test(readFileSync(join(ROOT, p), "utf8")));
    expect(users.sort()).toEqual(["app/chat/[id].tsx", "components/game/GameDetailView.tsx"]);
    const readers = ["app", "components", "lib"].flatMap(sources).filter((p) => /["'](player_photo|match_photo_versions|my_photo_version)["']/.test(readFileSync(join(ROOT, p), "utf8")));
    expect(readers.sort()).toEqual(["lib/crash.ts", "lib/playerPhoto.ts"]);
  });
  it("no camera: the picker is the system library picker, images only", () => {
    const src = readFileSync(join(ROOT, "lib/photoPicker.ts"), "utf8");
    expect(src).toContain("launchImageLibraryAsync");
    expect(src).not.toMatch(/launchCameraAsync|requestCameraPermissions|requestMediaLibraryPermissions/);
    expect(src).toMatch(/mediaTypes: \["images"\]/);
  });
});
