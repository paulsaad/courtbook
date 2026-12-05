/**
 * P2 (device test, 5 Dec): the profile photo control is in the green Profile header. The avatar carries a camera mark and
 * opens the photo sheet; the rules and who can see the photo are in the sheet, not on the page. The sheet holds the same
 * actions (ProfilePhotoActions), stays open while an upload runs, and closes when the account changes.
 */
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A" } } }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ProfilePhotoHeader } from "../components/ProfilePhoto";
import { PHOTO_TEXT, type Prepared } from "../lib/playerPhoto";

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

  it("tapping the avatar opens the sheet: preview, actions (Add photo), rules and who can see it", async () => {
    server([row({ state: "none" })]);
    await render(ui(qc(), "A"));
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    const sheet = within(screen.getByTestId("photo-sheet"));
    expect(sheet.getByText(PHOTO_TEXT.sheetTitle)).toBeTruthy();
    expect(sheet.getByTestId("my-photo")).toBeTruthy();
    expect(sheet.getByTestId("photo-actions")).toBeTruthy();
    expect(await sheet.findByText(PHOTO_TEXT.add)).toBeTruthy();
    expect(sheet.getByTestId("photo-rules").props.children).toBe(PHOTO_TEXT.rules);
    expect(sheet.getByText(PHOTO_TEXT.whoChecked)).toBeTruthy();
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

  it("uploads paused at the server: the sheet says so and offers no Add photo", async () => {
    // before pre-approval (0111) my_photo does not exist: the old read answers, and uploads stay off
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "my_photo") return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      if (fn === "my_photo_version") return { data: null, error: null };
      return { data: null, error: null };
    });
    await render(ui(qc(), "A"));
    await fireEvent.press(screen.getByTestId("profile-photo-open"));
    const sheet = within(screen.getByTestId("photo-sheet"));
    expect(await sheet.findByTestId("photo-uploads-off")).toBeTruthy();
    expect(sheet.queryByTestId("photo-choose")).toBeNull();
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
