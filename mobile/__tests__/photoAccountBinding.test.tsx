/**
 * Review of #194 (3 Dec), blocker: a photo write must belong to the account that started it. Account A opens the
 * picker; B signs in; A's operation must not upload to B (nor remove B's photo). Each test checks the authorization
 * actually used (the token passed to the server) and whether a write was attempted, not only what the screen shows.
 */
// The upload path itself stays qualified for activation: these tests run with uploads ON (0.9.0 ships them OFF,
// photoUploadsOff.test.tsx).
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>(async (fn: string) => (fn === "my_photo_version" ? { data: 5, error: null } : fn === "my_photo" ? { data: [{ state: "approved", approved_version: 5, pending_version: null, declined_version: null, declined_at: null }], error: null } : { data: null, error: null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging" }));
const mockViewer = { id: "A" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockViewer.id ? { status: "signed-in", session: { user: { id: mockViewer.id } } } : { status: "signed-out" }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));

import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfilePhotoActions } from "../components/ProfilePhoto";
import { PHOTO_TEXT, removePhoto, uploadPhoto, type Prepared, type RemoveDeps, type UploadDeps } from "../lib/playerPhoto";

/** The phone's stored session right now: who it belongs to and its token. Tests switch it like a real sign-in would. */
const stored = { userId: "A", token: "tok-A" };
const file: Prepared = { uri: "file:///cache/out.jpg", type: "image/jpeg", size: 1000, temp: ["file:///cache/pick.jpg", "file:///cache/out.jpg"] };
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
const up = (o: Partial<UploadDeps> = {}) => ({
  online: () => true, server: "https://staging.example",
  session: jest.fn(async () => ({ ...stored })),
  send: jest.fn(async () => ({ status: 200, body: { version: 9 } })), ...o,
}) as UploadDeps & { send: jest.Mock; session: jest.Mock };
const rm = (o: Partial<RemoveDeps> = {}) => ({
  online: () => true, server: "https://staging.example",
  session: jest.fn(async () => ({ ...stored })),
  remove: jest.fn(async () => ({ status: 200, body: { removed: true } })), ...o,
}) as RemoveDeps & { remove: jest.Mock; session: jest.Mock };
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function signInAs(id: string) { stored.userId = id; stored.token = `tok-${id}`; mockViewer.id = id; }

beforeEach(() => { jest.clearAllMocks(); signInAs("A"); });

describe("the write itself: only with the initiating account's own token", () => {
  it("upload: the stored session is already B's → nothing is sent", async () => {
    const d = up();
    signInAs("B");
    const r = await uploadPhoto(file, d, "A");
    expect(d.session).toHaveBeenCalledTimes(1);
    expect(d.send).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
  });
  it("upload: A's own session → sent with A's token, and only A's", async () => {
    const d = up();
    await uploadPhoto(file, d, "A");
    expect(d.send).toHaveBeenCalledWith("https://staging.example/api/player-photo", "tok-A", file);
  });
  it("upload: the operation ended while the session was being read → nothing is sent", async () => {
    let alive = true;
    const d = up({ session: jest.fn(async () => { alive = false; return { ...stored }; }) });
    const r = await uploadPhoto(file, d, "A", () => alive);
    expect(d.send).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: false, aborted: true });
  });
  it("remove: the stored session is B's → nothing removed", async () => {
    const d = rm();
    signInAs("B");
    await removePhoto(d, "A");
    expect(d.remove).not.toHaveBeenCalled();
  });
  it("remove: A's own session → DELETE with A's token only", async () => {
    const d = rm();
    await expect(removePhoto(d, "A")).resolves.toEqual({ ok: true });
    expect(d.remove).toHaveBeenCalledWith("https://staging.example/api/player-photo", "tok-A");
  });
  it("remove: no answer → 'not confirmed', not retried", async () => {
    const d = rm({ remove: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await expect(removePhoto(d, "A")).resolves.toEqual({ ok: false, message: PHOTO_TEXT.removeUnconfirmed });
    expect(d.remove).toHaveBeenCalledTimes(1);
  });
});

describe("Profile: an account change ends A's pending operation", () => {
  function screenFor(id: string, props: Partial<Parameters<typeof ProfilePhotoActions>[0]>, client: QueryClient) {
    return <QueryClientProvider client={client}><ProfilePhotoActions key={id} userId={id} {...props} /></QueryClientProvider>;
  }

  it("1. the picker is open; B signs in (the screen is replaced): A's picture is never sent, its files are deleted", async () => {
    const picked = deferred<Prepared | null>();
    const d = up();
    const cleanup = jest.fn();
    const client = qc();
    const view = await render(screenFor("A", { pick: () => picked.promise, deps: () => d, cleanup }, client));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    signInAs("B");
    await view.rerender(screenFor("B", { pick: jest.fn(), deps: () => d, cleanup }, client));   // A's screen unmounts
    await act(async () => { picked.resolve(file); });
    expect(d.session).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledWith(file.temp);
  });

  it("2. the picture is being prepared; the account changes on the same screen: nothing sent", async () => {
    const prepared = deferred<Prepared | null>();
    const d = up();
    const client = qc();
    const view = await render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" pick={() => prepared.promise} deps={() => d} cleanup={jest.fn()} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    signInAs("B");
    await view.rerender(<QueryClientProvider client={client}><ProfilePhotoActions userId="B" pick={jest.fn()} deps={() => d} cleanup={jest.fn()} /></QueryClientProvider>);
    await act(async () => { prepared.resolve(file); });
    expect(d.send).not.toHaveBeenCalled();
  });

  it("3. B signs in just before the token is read (A's screen still up): nothing sent with B's token", async () => {
    const d = up({ session: jest.fn(async () => { signInAs("B"); return { ...stored }; }) });
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={async () => file} deps={() => d} cleanup={jest.fn()} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(d.session).toHaveBeenCalled());
    expect(d.send).not.toHaveBeenCalled();
  });

  it("4. the removal confirmation is open; B signs in; then 'Remove' is tapped: nothing removed for anyone", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const d = rm();
    const client = qc();
    const view = await render(screenFor("A", { pick: jest.fn(), deps: () => up(), removeDeps: () => d }, client));
    await fireEvent.press(await screen.findByTestId("photo-remove"));
    signInAs("B");
    await view.rerender(screenFor("B", { pick: jest.fn(), deps: () => up(), removeDeps: () => d }, client));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => unknown }[];
    await act(async () => { await buttons.find((b) => b.text === PHOTO_TEXT.remove)!.onPress!(); });
    expect(d.session).not.toHaveBeenCalled();
    expect(d.remove).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it("5. A's upload is in flight when B signs in: it was sent with A's token (to A), and its answer is not shown to B", async () => {
    const answer = deferred<{ status: number; body: unknown }>();
    const d = up({ send: jest.fn(() => answer.promise) });
    const client = qc();
    const view = await render(screenFor("A", { pick: async () => file, deps: () => d, cleanup: jest.fn() }, client));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(d.send).toHaveBeenCalledTimes(1));
    expect(d.send.mock.calls[0][1]).toBe("tok-A");
    signInAs("B");
    await view.rerender(screenFor("B", { pick: jest.fn(), deps: () => d, cleanup: jest.fn() }, client));
    await act(async () => { answer.resolve({ status: 429, body: { error: "too many for A" } }); });
    expect(screen.queryByText("too many for A")).toBeNull();
    expect(screen.queryByTestId("photo-problem")).toBeNull();
  });

  it("one operation at a time, from the first tap: two taps open the picker once", async () => {
    const picked = deferred<Prepared | null>();
    const pick = jest.fn(() => picked.promise);
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={pick} deps={() => up()} cleanup={jest.fn()} /></QueryClientProvider>);
    const b = await screen.findByTestId("photo-choose");
    const press = b.props.onClick ?? b.props.onPress;
    await act(async () => { press(); press(); });
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => { picked.resolve(null); });
  });

  it("the temporary files are deleted after an upload, whether it worked or not", async () => {
    for (const status of [200, 500]) {
      const cleanup = jest.fn();
      const view = await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={async () => file} deps={() => up({ send: jest.fn(async () => ({ status, body: { version: 9 } })) })} cleanup={cleanup} /></QueryClientProvider>);
      await fireEvent.press(await screen.findByTestId("photo-choose"));
      await waitFor(() => expect(cleanup).toHaveBeenCalledWith(file.temp));
      await view.unmount();
    }
  });
});

describe("reading: the viewer is part of every key, and visibility fails closed", () => {
  const { Avatar } = jest.requireActual("../components/Avatar");
  const { useMatchPhotoVersions } = jest.requireActual("../lib/playerPhoto");

  it("A's cached picture is not served to B: B's own read is made, under B", async () => {
    mockRpc.mockImplementation(async (fn: string) => (fn === "player_photo" ? { data: [{ image: "\\x4d616e", version: 7 }], error: null } : { data: null, error: null }));
    const client = qc();
    const view = await render(<QueryClientProvider client={client}><Avatar id="p1" name="Rana" version={7} /></QueryClientProvider>);
    await waitFor(() => expect(client.getQueryData(["photo", "A", "p1", 7])).toBeTruthy());
    signInAs("B");
    mockRpc.mockClear();
    mockRpc.mockImplementation(async () => ({ data: [], error: null }));   // B may not see p1's photo
    await view.rerender(<QueryClientProvider client={client}><Avatar id="p1" name="Rana" version={7} /></QueryClientProvider>);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "p1" }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByTestId("avatar-photo-p1", { includeHiddenElements: true })).toBeNull();
  });

  it("who-may-see-whom: a re-read that fails (offline, an expired session, a refused call) shows nobody's picture", async () => {
    let fail = false;
    mockRpc.mockImplementation(async (fn: string) => (fn === "match_photo_versions"
      ? (fail ? { data: null, error: { message: "JWT expired" } } : { data: [{ profile_id: "p1", version: 7 }], error: null })
      : { data: null, error: null }));
    let seen: Map<string, number> | undefined;
    function Probe() { seen = useMatchPhotoVersions("m1", true).data; return null; }
    const client = qc();
    await render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
    await waitFor(() => expect(seen?.get("p1")).toBe(7));
    fail = true;
    await act(async () => { await client.refetchQueries({ queryKey: ["photo-versions"] }); });
    await waitFor(() => expect(client.getQueryState(["photo-versions", "A", "m1"])?.status).toBe("error"));
    await waitFor(() => expect(seen).toBeUndefined());
  });
});

// #254 contract (5 Dec): the route asks for the one-time photo rules (403). The rules are shown; "I agree" records them
// for the same account only; the person then chooses the photo again (nothing re-sent automatically).
describe("the one-time photo rules", () => {
  beforeEach(() => mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo" ? { data: [{ state: "approved", approved_version: 5, pending_version: null, declined_version: null, declined_at: null }], error: null } : { data: null, error: null })));
  type Btn = { text: string; onPress?: () => Promise<void> | void };
  const rulesAnswer = () => up({ send: jest.fn(async () => ({ status: 403, body: { error: "Please accept the photo rules first." } })) });
  it("403 rules: the rules are shown; I agree records them once and asks to choose again; nothing re-sent", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const d = rulesAnswer();
    const rulesRpc = jest.fn(async () => ({ error: null }));
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={async () => file} deps={() => d} cleanup={jest.fn()} rulesRpc={rulesRpc} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(PHOTO_TEXT.rulesTitle, expect.stringContaining(PHOTO_TEXT.rulesNotAllowed), expect.any(Array)));
    const agree = (alert.mock.calls.at(-1)![2] as Btn[]).find((b) => b.text === PHOTO_TEXT.rulesAgree)!;
    await act(async () => { await agree.onPress!(); });
    expect(rulesRpc).toHaveBeenCalledTimes(1);
    expect(rulesRpc).toHaveBeenCalledWith("accept_photo_rules");
    expect(await screen.findByText(PHOTO_TEXT.rulesAccepted)).toBeTruthy();
    expect(d.send).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });
  it("Not now: nothing recorded; the reason stays on screen", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const rulesRpc = jest.fn(async () => ({ error: null }));
    await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" pick={async () => file} deps={() => rulesAnswer()} cleanup={jest.fn()} rulesRpc={rulesRpc} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    const notNow = (alert.mock.calls.at(-1)![2] as Btn[]).find((b) => b.text === PHOTO_TEXT.rulesNotNow)!;
    await act(async () => { notNow.onPress!(); });
    expect(rulesRpc).not.toHaveBeenCalled();
    expect(await screen.findByText(PHOTO_TEXT.rulesRequired)).toBeTruthy();
    alert.mockRestore();
  });
  it("another account signed in before I agree: nothing is recorded for anyone", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const rulesRpc = jest.fn(async () => ({ error: null }));
    const client = qc();
    const view = await render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" pick={async () => file} deps={() => rulesAnswer()} cleanup={jest.fn()} rulesRpc={rulesRpc} /></QueryClientProvider>);
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    const agree = (alert.mock.calls.at(-1)![2] as Btn[]).find((b) => b.text === PHOTO_TEXT.rulesAgree)!;
    signInAs("B");
    await view.rerender(<QueryClientProvider client={client}><ProfilePhotoActions userId="B" pick={jest.fn()} deps={() => up()} cleanup={jest.fn()} rulesRpc={rulesRpc} /></QueryClientProvider>);
    await act(async () => { await agree.onPress!(); });
    expect(rulesRpc).not.toHaveBeenCalled();
    expect(screen.queryByText(PHOTO_TEXT.rulesAccepted)).toBeNull();
    alert.mockRestore();
  });
});
