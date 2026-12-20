/**
 * P2 (device test, 5 Dec): the profile photo control is in the green Profile header. The avatar carries a camera mark and
 * opens the photo sheet; the rules and who can see the photo are in the sheet, not on the page. The sheet holds the same
 * actions (ProfilePhotoActions), stays open while an upload runs, and closes when the account changes.
 */
// The upload path itself stays qualified for activation: these tests run with uploads ON (0.9.0 ships them OFF,
// photoUploadsOff.test.tsx).
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>();
jest.mock("../lib/photoSwitch", () => ({ ...jest.requireActual("../lib/photoSwitch"), cameraInBinary: () => false }));   // the library flow; the camera sheet: photoCrop.test
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A" } } }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ProfilePhotoHeader } from "../components/ProfilePhoto";
import { PHOTO_TEXT, type Prepared } from "../lib/playerPhoto";
import { color } from "../lib/theme";

type Row = { state: string; approved_version: number | null; pending_version: number | null; declined_version: number | null; declined_at: string | null };
const row = (o: Partial<Row>): Row => ({ state: "none", approved_version: null, pending_version: null, declined_version: null, declined_at: null, ...o });
function server(my: Row[]) {
  mockRpc.mockImplementation(async (fn: string) => {
    if (fn === "my_photo") return { data: my, error: null };
    if (fn === "player_photo") return { data: [{ image: "\\x52494646", version: 5 }], error: null };
    return { data: null, error: null };
  });
}
const avatar = { width: 60, height: 60 };
function ui(client: QueryClient, userId: string) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
      <QueryClientProvider client={client}><ProfilePhotoHeader userId={userId} name="Rana Khoury" avatarStyle={avatar} /></QueryClientProvider>
    </SafeAreaProvider>
  );
}
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => { jest.clearAllMocks(); });

describe("Profile header photo control (P2)", () => {
  it("shows the avatar with a camera mark; the sheet is closed; no rules or actions on the page", async () => {
    server([row({ state: "none" })]);
    await render(ui(qc(), "A"));
    expect(screen.getByTestId("profile-photo-open")).toBeTruthy();
    expect(screen.getByTestId("profile-photo-camera")).toBeTruthy();
    expect(screen.queryByTestId("photo-sheet")).toBeNull();
    expect(screen.queryByTestId("photo-actions")).toBeNull();
    expect(screen.queryByText(PHOTO_TEXT.rules)).toBeNull();
  });

  it("names the action for screen readers: add when there is no photo, change or remove when there is", async () => {
    server([row({ state: "none" })]);
    await render(ui(qc(), "A"));
    await waitFor(() => expect(screen.getByTestId("profile-photo-open").props.accessibilityLabel).toBe(PHOTO_TEXT.openAdd));
    server([row({ state: "approved", approved_version: 5 })]);
    await render(ui(qc(), "A"));
    await waitFor(() => expect(screen.getAllByTestId("profile-photo-open").at(-1)!.props.accessibilityLabel).toBe(PHOTO_TEXT.openChange));
  });

  // device test 5 Dec: minimal sheet. Title, the photo, an emerald Add photo button with a camera, Close. No paragraphs.
  it("tapping the avatar opens a minimal sheet: title, photo, Add photo (emerald, camera, white words), Close; no paragraphs", async () => {
    server([row({ state: "none" })]);
    await render(ui(qc(), "A"));
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    const sheet = within(screen.getByTestId("photo-sheet"));
    expect(sheet.getByText(PHOTO_TEXT.sheetTitle)).toBeTruthy();
    expect(sheet.getByTestId("my-photo")).toBeTruthy();
    const add = await sheet.findByTestId("photo-choose");
    expect(add.props.accessibilityLabel).toBe(PHOTO_TEXT.add);   // 18 Dec wording
    const { StyleSheet: SS } = jest.requireActual("react-native");
    const look = SS.flatten(typeof add.props.style === "function" ? add.props.style({ pressed: false }) : add.props.style);
    expect(look.backgroundColor).toBe(color.cedar);
    expect(SS.flatten(within(add).getByText(PHOTO_TEXT.add).props.style).color).toBe(color.onDark);
    for (const t of [PHOTO_TEXT.rules, PHOTO_TEXT.whoChecked, PHOTO_TEXT.who, PHOTO_TEXT.uploadsUnavailable]) expect(sheet.queryByText(t)).toBeNull();
    expect(sheet.queryByTestId("photo-rules")).toBeNull();
    expect(SS.flatten(sheet.getByTestId("my-photo").props.style).width).toBe(96);
    await fireEvent.press(sheet.getByTestId("photo-sheet-close"));
    expect(screen.queryByTestId("photo-sheet")).toBeNull();
  });

  it("an existing photo: the sheet offers Change photo and Remove photo", async () => {
    server([row({ state: "approved", approved_version: 5 })]);
    await render(ui(qc(), "A"));
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    const sheet = within(screen.getByTestId("photo-sheet"));
    expect(await sheet.findByText(PHOTO_TEXT.change)).toBeTruthy();
    expect(sheet.getByText(PHOTO_TEXT.remove)).toBeTruthy();
  });

  it("no moderation on this server: Add photo is there, and a tap says so at once (nothing opens, nothing is silent)", async () => {
    // before pre-approval (0111) my_photo does not exist: the old read answers, and uploads stay off
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "my_photo") return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      if (fn === "my_photo_version") return { data: null, error: null };
      return { data: null, error: null };
    });
    const pick = jest.fn(async () => null);
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={{ pick, cleanup: jest.fn() }} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    const sheet = within(screen.getByTestId("photo-sheet"));
    await fireEvent.press(await sheet.findByTestId("photo-choose"));
    expect(await sheet.findByTestId("photo-problem")).toHaveTextContent(PHOTO_TEXT.uploadsUnavailable);
    expect(pick).not.toHaveBeenCalled();
  });

  it("another account: an open sheet closes", async () => {
    server([row({ state: "none" })]);
    const client = qc();
    const view = await render(ui(client, "A"));
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    expect(screen.getByTestId("photo-sheet")).toBeTruthy();
    await view.rerender(ui(client, "B"));
    expect(screen.queryByTestId("photo-sheet")).toBeNull();
  });
});

describe("the sheet stays open while an upload runs (its answer is shown, nothing is cut short)", () => {
  it("Close and the system back do nothing until the upload answers; then the answer is shown and Close works", async () => {
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "my_photo") return { data: [row({ state: "none" })], error: null };
      return { data: null, error: null };
    });
    let answer!: (r: { status: number; body: unknown }) => void;
    const send = jest.fn(() => new Promise<{ status: number; body: unknown }>((r) => { answer = r; }));
    const actions = {
      pick: async (): Promise<Prepared> => ({ uri: "file:///p.webp", type: "image/webp", size: 1000 }),
      deps: () => ({ online: () => true, session: async () => ({ userId: "A", token: "tok" }), server: "https://staging.example", send }),
      cleanup: jest.fn(),
    };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={actions} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    // In flight: neither Close nor a tap outside (the same close as the system back) closes the sheet.
    await fireEvent.press(screen.getByTestId("photo-sheet-close"));
    expect(screen.getByTestId("photo-sheet")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("photo-sheet-backdrop", { includeHiddenElements: true }));
    expect(screen.getByTestId("photo-sheet")).toBeTruthy();
    // The server answers: the answer is shown in the sheet, and Close works again.
    await act(async () => { answer({ status: 200, body: { version: 9, state: "pending" } }); });
    expect(await within(screen.getByTestId("photo-sheet")).findByTestId("photo-said")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("photo-sheet-close"));
    expect(screen.queryByTestId("photo-sheet")).toBeNull();
  });
});

// iPhone 11, 5 Dec: taps seemed to do nothing, and the chosen photo never appeared. Every step is now said at once;
// the chosen photo is shown marked "not saved yet" and never as published; the server's answer replaces it.
describe("after a save (18 Dec photo UX)", () => {
  it("the sheet closes by itself and the profile shows the new photo; a refused replacement keeps the sheet open and the old photo", async () => {
    server([row({ state: "approved", approved_version: 4 })]);
    const send = jest.fn(async () => ({ status: 200, body: { version: 5, state: "approved" } }));
    const actions = { pick: async () => ({ uri: "file:///cache/out.jpg", type: "image/jpeg", size: 1000, temp: [] }),
      deps: () => ({ online: () => true, session: async () => ({ userId: "A", token: "tok" }), server: "https://s", send }), cleanup: jest.fn() };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={actions} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("photo-sheet")).toBeNull());
  });
  it("a refused replacement: the sheet stays open with one short sentence; the old photo is still offered (Remove)", async () => {
    server([row({ state: "approved", approved_version: 4 })]);
    const send = jest.fn(async () => ({ status: 422, body: { error: "This photo can't be used. Choose another one." } }));
    const actions = { pick: async () => ({ uri: "file:///cache/out.jpg", type: "image/jpeg", size: 1000, temp: [] }),
      deps: () => ({ online: () => true, session: async () => ({ userId: "A", token: "tok" }), server: "https://s", send }), cleanup: jest.fn() };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={actions} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    expect(await screen.findByTestId("photo-problem")).toHaveTextContent("This photo can't be used. Choose another one.");
    expect(screen.getByTestId("photo-sheet")).toBeTruthy();
    expect(screen.getByTestId("photo-remove")).toBeTruthy();
  });
});

describe("feedback from the first tap to the server's answer", () => {
  function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
  it("opening (spinner) → chosen (dimmed, Saving…) → paused: the chosen photo goes, the reason stays", async () => {
    server([row({ state: "none" })]);
    const picked = deferred<Prepared | null>();
    let tell!: (uri: string) => void;
    const answer = deferred<{ status: number; body: unknown }>();
    const send = jest.fn(() => answer.promise);
    const actions = {
      pick: (onPicked?: (uri: string) => void) => { tell = onPicked!; return picked.promise; },
      deps: () => ({ online: () => true, session: async () => ({ userId: "A", token: "tok" }), server: "https://staging.example", send }),
      cleanup: jest.fn(),
    };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={actions} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    // 18 Dec (photo UX): a spinner on the button at once, no sentence while the picker opens
    expect(screen.getByTestId("photo-choose").props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.queryByTestId("photo-working")).toBeNull();
    await act(async () => { tell("file:///cache/picked.jpg"); });
    expect(screen.getByTestId("photo-chosen")).toBeTruthy();                                   // the chosen photo appears, dimmed (not saved)
    expect(screen.getByTestId("photo-working")).toHaveTextContent(PHOTO_TEXT.saving);
    await act(async () => { picked.resolve({ uri: "file:///cache/out.jpg", type: "image/jpeg", size: 1000, temp: [] }); });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("photo-working")).toHaveTextContent(PHOTO_TEXT.saving);
    expect(screen.getByTestId("photo-chosen")).toBeTruthy();
    await act(async () => { answer.resolve({ status: 503, body: { error: PHOTO_TEXT.paused } }); });
    await waitFor(() => expect(screen.queryByTestId("photo-chosen")).toBeNull());             // never shown as published
    expect(screen.getByTestId("photo-problem")).toHaveTextContent(PHOTO_TEXT.paused);
    expect(screen.queryByTestId("photo-working")).toBeNull();
  });
  it("the picker cancelled: back to normal, nothing said, nothing sent", async () => {
    server([row({ state: "none" })]);
    const send = jest.fn();
    const actions = { pick: async () => null, deps: () => ({ online: () => true, session: async () => ({ userId: "A", token: "t" }), server: "https://s", send }), cleanup: jest.fn() };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
        <QueryClientProvider client={qc()}><ProfilePhotoHeader userId="A" name="Rana" avatarStyle={avatar} actions={actions as never} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    await fireEvent.press(await screen.findByTestId("photo-choose"));
    await waitFor(() => expect(screen.queryByTestId("photo-working")).toBeNull());
    expect(screen.queryByTestId("photo-problem")).toBeNull();
    expect(screen.queryByTestId("photo-chosen")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});
