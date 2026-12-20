/**
 * Photo pre-approval (0111, Main's #198; contract docs/profile-photo/API.md "Pre-approval", 3 Dec) and the second review
 * of #194 (3 Dec): cached visibility is never shown while the read is not allowed, an open game or chat re-reads within a
 * bounded time, and a block re-reads at once.
 */
// The upload path itself stays qualified for activation: these tests run with uploads ON (0.9.0 ships them OFF,
// photoUploadsOff.test.tsx).
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
const mockViewer = { id: "A" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockViewer.id ? { status: "signed-in", session: { user: { id: mockViewer.id } } } : { status: "signed-out" }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));

import { act, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MyPhoto, ProfilePhotoActions } from "../components/ProfilePhoto";
import {
  fetchMyPhoto, PHOTO_AUTH_MAX_AGE_MS, PHOTO_REFRESH_MS, PHOTO_TEXT, uploadPhoto, useMatchPhotoVersions, useMyPendingImage, type UploadDeps,
} from "../lib/playerPhoto";
import { noticeTarget, kindIcon, usePhotoDecisionRefresh, type Notice } from "../lib/activity";
import { afterBlockChange } from "../lib/safety";

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (client: QueryClient) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const WEBP = "\\x" + "52494646".padEnd(128, "0");   // any bytea: the image is not decoded in tests
type Row = { state: string; approved_version: number | null; pending_version: number | null; declined_version: number | null; declined_at: string | null };
const row = (o: Partial<Row>): Row => ({ state: "none", approved_version: null, pending_version: null, declined_version: null, declined_at: null, ...o });
function server(my: Row[] | "missing", extra: Record<string, { data: unknown; error: unknown }> = {}) {
  mockRpc.mockImplementation(async (fn: string) => {
    if (fn === "my_photo") return my === "missing" ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } } : { data: my, error: null };
    if (fn === "my_photo_version") return { data: 5, error: null };
    if (fn === "my_pending_photo") return { data: [{ image: WEBP, version: 8, uploaded_at: "2026-12-03T10:00:00Z" }], error: null };
    if (fn === "player_photo") return { data: [{ image: WEBP, version: 5 }], error: null };
    return extra[fn] ?? { data: null, error: null };
  });
}

const called = (fn: string) => mockRpc.mock.calls.some((c) => c[0] === fn);

beforeEach(() => { jest.clearAllMocks(); mockViewer.id = "A"; });

describe("my photo's state (my_photo)", () => {
  const rpc = (r: { data: unknown; error: unknown }, old: { data: unknown; error: unknown } = { data: 5, error: null }) => {
    const myPhotoVersion = jest.fn(async () => old);
    return { myPhoto: async () => r, myPhotoVersion };
  };

  it.each([
    [row({ state: "pending", approved_version: 5, pending_version: 8 }), { state: "pending", approved: 5, pending: 8, declined: null }],
    [row({ state: "declined", approved_version: 5, declined_version: 7, declined_at: "x" }), { state: "declined", approved: 5, pending: null, declined: 7 }],
    [row({ state: "approved", approved_version: 5 }), { state: "approved", approved: 5, pending: null, declined: null }],
    [row({ state: "none" }), { state: "none", approved: null, pending: null, declined: null }],
  ])("%j", async (r, expected) => {
    await expect(fetchMyPhoto(rpc({ data: [r], error: null }))).resolves.toEqual({ ...expected, preapproval: true });
  });
  it("a refusal is never carried against a newer picture: declined_version is ignored unless the state is 'declined'", async () => {
    await expect(fetchMyPhoto(rpc({ data: [row({ state: "pending", pending_version: 9, declined_version: 7 })], error: null })))
      .resolves.toMatchObject({ state: "pending", declined: null });
  });
  it("no row (suspended or closing): null, shown as initials", async () => {
    await expect(fetchMyPhoto(rpc({ data: [], error: null }))).resolves.toBeNull();
  });
  it("a server before 0111: my_photo_version, public at once, no pre-approval text", async () => {
    const f = rpc({ data: null, error: { code: "PGRST202" } });
    await expect(fetchMyPhoto(f)).resolves.toEqual({ state: "approved", approved: 5, pending: null, declined: null, preapproval: false });
    expect(f.myPhotoVersion).toHaveBeenCalledTimes(1);
  });
  it("any other error is an error (not a guessed state)", async () => {
    await expect(fetchMyPhoto(rpc({ data: null, error: { code: "08006", message: "offline" } }))).rejects.toBeTruthy();
  });
  it("an unknown state is an error", async () => {
    await expect(fetchMyPhoto(rpc({ data: [row({ state: "published" })], error: null }))).rejects.toThrow(/unknown state/);
  });
});

describe("upload answer", () => {
  const deps = (body: unknown): UploadDeps => ({
    online: () => true, server: "https://s", session: async () => ({ userId: "A", token: "tok-A" }),
    send: async () => ({ status: 200, body }),
  });
  const f = { uri: "file:///cache/x.jpg", type: "image/jpeg", size: 10 };
  it("0111: pending", async () => {
    await expect(uploadPhoto(f, deps({ version: 8, state: "pending" }), "A")).resolves.toEqual({ ok: true, version: 8, state: "pending" });
  });
  it("no state (before 0111): approved, as the contract says", async () => {
    await expect(uploadPhoto(f, deps({ version: 8 }), "A")).resolves.toEqual({ ok: true, version: 8, state: "approved" });
  });
});

describe("Profile with pre-approval", () => {
  const page = (client = qc()) => render(
    <QueryClientProvider client={client}>
      <MyPhoto userId="A" name="Rami Haddad" style={{}} />
      <ProfilePhotoActions userId="A" pick={async () => null} cleanup={() => {}} />
    </QueryClientProvider>,
  );

  it("pending: I see my waiting picture, marked waiting; Change and Remove; no 'checked by our team' paragraph", async () => {
    server([row({ state: "pending", approved_version: 5, pending_version: 8 })]);
    await page();
    expect(await screen.findByTestId("my-photo-pending-image")).toBeTruthy();
    expect(screen.getByTestId("photo-pending").props.children).toBe(PHOTO_TEXT.pending);
    expect(screen.queryByText(PHOTO_TEXT.whoChecked)).toBeNull();
    expect(screen.getByTestId("photo-remove")).toBeTruthy();
    expect(called("my_pending_photo")).toBe(true);
  });
  it("first picture pending (nothing approved yet): Remove is offered, since removal clears the pending one", async () => {
    server([row({ state: "pending", pending_version: 8 })]);
    await page();
    expect(await screen.findByTestId("photo-remove")).toBeTruthy();
    expect(await screen.findByTestId("my-photo-pending-image")).toBeTruthy();
  });
  it("declined: the approved picture (or initials) with the declined text", async () => {
    server([row({ state: "declined", approved_version: 5, declined_version: 7, declined_at: "x" })]);
    await page();
    expect(await screen.findByTestId("my-photo-image")).toBeTruthy();
    expect(screen.getByTestId("photo-declined").props.children).toBe(PHOTO_TEXT.declined);
    expect(called("my_pending_photo")).toBe(false);
  });
  it("approved: my picture, no status line", async () => {
    server([row({ state: "approved", approved_version: 5 })]);
    await page();
    expect(await screen.findByTestId("my-photo-image")).toBeTruthy();
    expect(screen.queryByTestId("photo-pending")).toBeNull();
    expect(screen.queryByTestId("photo-declined")).toBeNull();
  });
  it("suspended or closing (no row): initials, Add only", async () => {
    server([]);
    await page();
    await waitFor(() => expect(called("my_photo")).toBe(true));
    expect(screen.queryByTestId("my-photo-image")).toBeNull();
    expect(screen.queryByTestId("photo-remove")).toBeNull();
  });
  // 5 Dec: the Add button stays visible so a tap is never silent; with no capability it says so at once and opens nothing
  const tap = async () => { const b = await screen.findByTestId("photo-choose"); await act(async () => { await (b.props.onClick ?? b.props.onPress)(); }); };
  it("a server before 0111: NO uploads (a photo would be public unmoderated): the picker never opens, it says why; remove still works", async () => {
    server("missing");
    const pick = jest.fn(async () => null);
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={pick} cleanup={() => {}} /></QueryClientProvider>);
    expect(await screen.findByTestId("photo-remove")).toBeTruthy();
    await tap();
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.uploadsUnavailable);
    expect(screen.queryByText(PHOTO_TEXT.whoChecked)).toBeNull();
  });
  it("while my photo's state is unknown (failed read), uploads are off too: no picker, it says why", async () => {
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo" ? { data: null, error: { code: "08006", message: "offline" } } : { data: null, error: null }));
    const pick = jest.fn(async () => null);
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={pick} cleanup={() => {}} /></QueryClientProvider>);
    await waitFor(() => expect(called("my_photo")).toBe(true));
    await act(async () => {});
    await tap();
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.uploadsUnavailable);
  });
  it("round 4: an earlier success is not trusted after a failed refresh: the picker no longer opens", async () => {
    server([row({ state: "approved", approved_version: 5 })]);
    const client = qc();
    const pick = jest.fn(async () => null);
    await render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" pick={pick} cleanup={() => {}} /></QueryClientProvider>);
    expect(await screen.findByTestId("photo-choose")).toBeTruthy();
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo" ? { data: null, error: { code: "08006", message: "offline" } } : { data: null, error: null }));
    await act(async () => { await client.refetchQueries({ queryKey: ["my-photo"] }); });
    await tap();
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.uploadsUnavailable);
  });
  // 11 Dec (CI flake on 457708e8, review item 4): the tap's handler can belong to a render from BEFORE the failed refresh
  // (React had not re-rendered yet). Deterministic reproduction: keep that render's handler, fail the refresh, call it.
  // Before the fix the picker opened (the stale render said "moderation on"); now the cache's latest state is read too.
  it("round 4 (race): a handler from before the failed refresh does not open the picker", async () => {
    server([row({ state: "approved", approved_version: 5 })]);
    const client = qc();
    const pick = jest.fn(async () => null);
    await render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" pick={pick} cleanup={() => {}} /></QueryClientProvider>);
    const b = await screen.findByTestId("photo-choose");
    const stale = b.props.onClick ?? b.props.onPress;                // this render's closure: canUpload true
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo" ? { data: null, error: { code: "08006", message: "offline" } } : { data: null, error: null }));
    await client.refetchQueries({ queryKey: ["my-photo"] }).catch(() => {});   // outside act: no re-render forced
    await act(async () => { await stale(); });
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.uploadsUnavailable);
  });
  it("round 4: the capability is read again just before sending; if moderation is gone, nothing is sent", async () => {
    server([row({ state: "approved", approved_version: 5 })]);
    const send = jest.fn(async () => ({ status: 200, body: { version: 9, state: "pending" } }));
    const deps = () => ({ online: () => true, server: "https://s", session: async () => ({ userId: "A", token: "tok-A" }), send }) as UploadDeps;
    const file = { uri: "file:///cache/x.jpg", type: "image/jpeg", size: 10, temp: [] };
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={async () => file} deps={deps} cleanup={() => {}} /></QueryClientProvider>);
    const b = await screen.findByTestId("photo-choose");
    server("missing");                                             // the server loses pre-approval before the tap
    await act(async () => { await (b.props.onClick ?? b.props.onPress)(); });
    await waitFor(() => expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.uploadsUnavailable));
    expect(send).not.toHaveBeenCalled();
  });
  it("with pre-approval (0111), Add opens the picker", async () => {
    server([row({ state: "none" })]);
    const pick = jest.fn(async () => null);
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={pick} cleanup={() => {}} /></QueryClientProvider>);
    await tap();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("photo-problem")).toBeNull();
  });
  it("while a picture is waiting, the state is read again every minute (the decision shows without reopening)", async () => {
    jest.useFakeTimers();
    try {
      server([row({ state: "pending", approved_version: 5, pending_version: 8 })]);
      await page();
      await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      const before = mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length;
      server([row({ state: "approved", approved_version: 8 })]);
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_REFRESH_MS + 10); });
      expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length).toBeGreaterThan(before);
      expect(screen.queryByTestId("photo-pending")).toBeNull();
    } finally { jest.useRealTimers(); }
  });
  it("another account's waiting picture is never read: only while the viewer is that account", async () => {
    server([row({ state: "pending", pending_version: 8 })]);
    mockViewer.id = "B";
    const { result } = await renderHook(() => useMyPendingImage("A", 8), { wrapper: wrap(qc()) });
    await act(async () => {});
    expect(result.current.data).toBeUndefined();
    expect(called("my_pending_photo")).toBe(false);
  });
});

describe("decision notices", () => {
  it("photo_approved and photo_declined open Profile; icons", () => {
    expect(noticeTarget({ kind: "photo_approved", match_id: null })).toMatchObject({ pathname: "/profile" });
    expect(noticeTarget({ kind: "photo_declined", match_id: null })).toMatchObject({ pathname: "/profile" });
    expect(kindIcon("photo_approved")).toBe("check");
    expect(kindIcon("photo_declined")).toBe("close");
  });
  it("a new decision notice re-reads my photo's state (the notice itself is never the state)", async () => {
    const client = qc();
    const spy = jest.spyOn(client, "invalidateQueries");
    const n = (id: string, kind: string): Notice => ({ id, kind, match_id: null, body: "x", created_at: "2026-12-03T10:00:00Z", read_at: null });
    const { rerender } = await renderHook(({ rows }: { rows: Notice[] }) => usePhotoDecisionRefresh(rows), { wrapper: wrap(client), initialProps: { rows: [n("1", "match_message")] } });
    expect(spy).not.toHaveBeenCalled();
    await rerender({ rows: [n("2", "photo_approved"), n("1", "match_message")] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["my-photo"] });
  });
});

describe("visibility in an open game or chat (review of #194, round 2)", () => {
  const versions = (rows: { profile_id: string; version: number }[] | Error) =>
    mockRpc.mockImplementation(async (fn: string) => (fn === "match_photo_versions" ? (rows instanceof Error ? { data: null, error: rows } : { data: rows, error: null }) : { data: null, error: null }));

  it("cached versions are not shown once the read is no longer allowed (removed from the game, signed out)", async () => {
    versions([{ profile_id: "P", version: 3 }]);
    const client = qc();
    const { result, rerender } = await renderHook(({ allowed }: { allowed: boolean }) => useMatchPhotoVersions("m1", allowed), { wrapper: wrap(client), initialProps: { allowed: true } });
    await waitFor(() => expect(result.current.data?.get("P")).toBe(3));
    await rerender({ allowed: false });                                    // e.g. chat: no longer a member
    expect(result.current.data).toBeUndefined();
    expect(client.getQueryData(["photo-versions", "A", "m1"])).toBeTruthy();   // the cache still holds it: suppressed, not shown
  });
  it("an open screen re-reads within PHOTO_REFRESH_MS: a block or the 30 days ending removes the photo", async () => {
    jest.useFakeTimers();
    try {
      versions([{ profile_id: "P", version: 3 }]);
      const { result } = await renderHook(() => useMatchPhotoVersions("m1", true), { wrapper: wrap(qc()) });
      await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      expect(result.current.data?.get("P")).toBe(3);
      versions([]);                                                   // the server no longer allows it
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_REFRESH_MS + 10); });
      expect(result.current.data?.has("P")).toBe(false);
    } finally { jest.useRealTimers(); }
  });
  it("a re-read that fails on an open screen: no photos (fail closed), not the earlier answer", async () => {
    jest.useFakeTimers();
    try {
      versions([{ profile_id: "P", version: 3 }]);
      const { result } = await renderHook(() => useMatchPhotoVersions("m1", true), { wrapper: wrap(qc()) });
      await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      expect(result.current.data?.get("P")).toBe(3);
      versions(new Error("offline"));
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_REFRESH_MS + 10); });
      expect(result.current.data).toBeUndefined();
    } finally { jest.useRealTimers(); }
  });
  it("offline: the paused re-read keeps the answer only up to PHOTO_AUTH_MAX_AGE_MS, then initials; back online it is read again", async () => {
    jest.useFakeTimers();
    try {
      versions([{ profile_id: "P", version: 3 }]);
      const { result } = await renderHook(() => useMatchPhotoVersions("m1", true), { wrapper: wrap(qc()) });
      await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      expect(result.current.data?.get("P")).toBe(3);
      await act(async () => { onlineManager.setOnline(false); });
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_REFRESH_MS + 10); });
      expect(result.current.fetchStatus === "paused" || !result.current.isFetching).toBe(true);
      expect(result.current.isError).toBe(false);                   // paused, not an error …
      expect(result.current.data?.get("P")).toBe(3);                // … and still within the bound
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_AUTH_MAX_AGE_MS); });
      expect(result.current.data).toBeUndefined();                   // past the bound: initials
      await act(async () => { onlineManager.setOnline(true); });
      await act(async () => { await jest.advanceTimersByTimeAsync(PHOTO_REFRESH_MS + 10); });
      expect(result.current.data?.get("P")).toBe(3);                 // a successful read restores it
    } finally { onlineManager.setOnline(true); jest.useRealTimers(); }
  });
  it("blocking someone re-reads every game's photo visibility at once", () => {
    const client = qc();
    const spy = jest.spyOn(client, "invalidateQueries");
    afterBlockChange(client);
    expect(spy).toHaveBeenCalledWith({ queryKey: ["photo-versions"] });
  });
});
