/**
 * WS2 (Paul, 23 Dec): the Profile tab shows the player's APPROVED photo as a round avatar, the person icon otherwise.
 * Covered: none / approved / pending-only / removed / replaced, read failures and an image that cannot be drawn,
 * selected and unselected states, the icon box size, sign-out and switching accounts (never the previous account's
 * picture), and the Arabic (RTL) layout.
 */
type Row = { state: string; approved_version: number | null; pending_version: number | null; declined_version: number | null };
const mockDb: Record<string, { mine: Row | "error"; image?: { image: string; version: number } | "error" }> = {};
const mockViewer = { id: "A" as string | null };
const mockRpc = jest.fn(async (fn: string, args?: { p_subject?: string }) => {
  const who = mockViewer.id ?? "";
  if (fn === "my_photo") {
    const m = mockDb[who]?.mine;
    return m === "error" ? { data: null, error: { message: "boom" } } : { data: m ? [m] : [], error: null };
  }
  if (fn === "player_photo") {
    const img = mockDb[args?.p_subject ?? ""]?.image;
    return img === "error" ? { data: null, error: { message: "boom" } } : { data: img ? [img] : [], error: null };
  }
  return { data: null, error: null };
});
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, a?: object) => mockRpc(fn, a as { p_subject?: string }) } }));
jest.mock("expo-image", () => {
  const { View } = jest.requireActual("react-native");
  return { Image: (p: object) => { const R = jest.requireActual("react"); return R.createElement(View, p); } };
});
jest.mock("../lib/session", () => ({ useSession: () => (mockViewer.id ? { status: "signed-in", session: { user: { id: mockViewer.id } } } : { status: "signed-out" }) }));

import { I18nManager, StyleSheet } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfileTabIcon, TAB_ICON_SIZE } from "../components/ProfileTabIcon";
import { photoKeys } from "../lib/playerPhoto";
import { color } from "../lib/theme";

const IMG_A = "\\x" + "aa".repeat(6);
const IMG_A2 = "\\x" + "a2".repeat(6);
const IMG_B = "\\x" + "bb".repeat(6);
const approved = (v: number | null): Row => ({ state: v == null ? "none" : "approved", approved_version: v, pending_version: null, declined_version: null });

let qc: QueryClient;
async function mount(focused = false) {
  const view = await render(<QueryClientProvider client={qc}><ProfileTabIcon focused={focused} /></QueryClientProvider>);
  return view;
}
const H = { includeHiddenElements: true };   // the avatar is hidden from screen readers on purpose
const avatar = () => screen.queryByTestId("profile-tab-avatar-image", H);
const called = (fn: string) => mockRpc.mock.calls.some((c) => c[0] === fn);
const icon = () => screen.queryByTestId("profile-tab-icon", H);

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(mockDb)) delete mockDb[k];
  mockViewer.id = "A";
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => qc.clear());

describe("what the Profile tab shows", () => {
  it("no photo: the generic person icon", async () => {
    mockDb.A = { mine: approved(null) };
    await mount();
    await waitFor(() => expect(called("my_photo")).toBe(true));
    expect(icon()).toBeTruthy();
    expect(avatar()).toBeNull();
    expect(mockRpc).not.toHaveBeenCalledWith("player_photo", expect.anything());
  });

  it("approved photo: a round avatar of exactly that version", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    expect(icon()).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "A" });
    expect(avatar()!.props.source).toEqual({ uri: expect.stringMatching(/^data:image\/webp;base64,/) });
  });

  it("only a picture waiting for the check: the icon (the tab shows approved photos only)", async () => {
    mockDb.A = { mine: { state: "pending", approved_version: null, pending_version: 7, declined_version: null } };
    await mount();
    await waitFor(() => expect(called("my_photo")).toBe(true));
    expect(icon()).toBeTruthy();
    expect(called("my_pending_photo")).toBe(false);
  });

  it("a new picture waiting while an approved one exists: the approved one stays", async () => {
    mockDb.A = { mine: { state: "pending", approved_version: 5, pending_version: 6, declined_version: null }, image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
  });

  it("the server answers a different version than asked (replaced meanwhile): the icon, never a stale picture", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A2, version: 6 } };
    await mount();
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "A" }));
    await act(async () => {});
    expect(avatar()).toBeNull();
    expect(icon()).toBeTruthy();
  });
});

describe("failures fall back to the icon", () => {
  it("my_photo fails", async () => {
    mockDb.A = { mine: "error" };
    await mount();
    await waitFor(() => expect(called("my_photo")).toBe(true));
    await act(async () => {});
    expect(icon()).toBeTruthy();
  });
  it("the picture read fails", async () => {
    mockDb.A = { mine: approved(5), image: "error" };
    await mount();
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "A" }));
    await act(async () => {});
    expect(icon()).toBeTruthy();
  });
  it("the picture cannot be drawn (onError): the icon, no broken image", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    await act(async () => { fireEvent(avatar()!, "error", { error: "decode" }); });
    await waitFor(() => expect(avatar()).toBeNull());
    expect(icon()).toBeTruthy();
  });
});

describe("changes are shown at once", () => {
  it("removed: after the photo change re-read, the icon", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    mockDb.A = { mine: approved(null) };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["my-photo"] }); });
    await waitFor(() => expect(icon()).toBeTruthy());
    expect(avatar()).toBeNull();
  });
  it("replaced and approved: the new version is read and shown", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    const first = avatar()!.props.source.uri;
    mockDb.A = { mine: approved(6), image: { image: IMG_A2, version: 6 } };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["my-photo"] }); });
    await waitFor(() => expect(avatar()!.props.source.uri).not.toBe(first));
    expect(qc.getQueryData(photoKeys.image("A", "A", 6))).toBe(avatar()!.props.source.uri);
  });
});

describe("accounts: never another account's picture", () => {
  it("signed out: the icon, and nothing is read", async () => {
    mockViewer.id = null;
    const v = await mount();
    await act(async () => {});
    expect(icon()).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it("A signs out: A's avatar goes at once, even before the cache is cleared", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    const v = await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    mockViewer.id = null;
    await v.rerender(<QueryClientProvider client={qc}><ProfileTabIcon focused={false} /></QueryClientProvider>);
    expect(avatar()).toBeNull();
    expect(icon()).toBeTruthy();
  });
  it("A → B (B has no photo): the icon, not A's cached picture", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    mockDb.B = { mine: approved(null) };
    const v = await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    mockViewer.id = "B";
    await v.rerender(<QueryClientProvider client={qc}><ProfileTabIcon focused={false} /></QueryClientProvider>);
    expect(avatar()).toBeNull();
    await waitFor(() => expect(called("my_photo")).toBe(true));
    await act(async () => {});
    expect(avatar()).toBeNull();
  });
  it("A → B (both with version 5): B sees B's picture, read under B", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    mockDb.B = { mine: approved(5), image: { image: IMG_B, version: 5 } };
    const v = await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    const aUri = avatar()!.props.source.uri;
    mockViewer.id = "B";
    await v.rerender(<QueryClientProvider client={qc}><ProfileTabIcon focused={false} /></QueryClientProvider>);
    await waitFor(() => expect(avatar()).toBeTruthy());
    expect(avatar()!.props.source.uri).not.toBe(aUri);
    expect(mockRpc).toHaveBeenCalledWith("player_photo", { p_subject: "B" });
    expect(avatar()!.props.recyclingKey).toBe("B");
  });
});

describe("states and size", () => {
  const box = () => StyleSheet.flatten(screen.getByTestId(/profile-tab-avatar(-selected)?$/, H).props.style);
  it("selected: 2 pt emerald ring; not selected: hairline inactive ring; both the tab icon size", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    const v = await mount(true);
    await waitFor(() => expect(screen.getByTestId("profile-tab-avatar-selected", H)).toBeTruthy());
    expect(box()).toMatchObject({ width: TAB_ICON_SIZE, height: TAB_ICON_SIZE, borderRadius: TAB_ICON_SIZE / 2, borderWidth: 2, borderColor: color.cedar });
    await v.rerender(<QueryClientProvider client={qc}><ProfileTabIcon focused={false} /></QueryClientProvider>);
    expect(box()).toMatchObject({ width: TAB_ICON_SIZE, height: TAB_ICON_SIZE, borderWidth: 1, borderColor: color.ink3 });
  });
  it("the size is the other tab icons' size (25)", () => {
    expect(TAB_ICON_SIZE).toBe(25);
  });
  it("hidden from screen readers (the tab's own label says Profile)", async () => {
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    expect(screen.getByTestId("profile-tab-avatar", H).props.importantForAccessibility).toBe("no-hide-descendants");
  });
});

describe("Arabic (RTL)", () => {
  const was = I18nManager.isRTL;
  afterEach(() => { (I18nManager as { isRTL: boolean }).isRTL = was; });
  it("the same round avatar, no left/right-dependent style", async () => {
    (I18nManager as { isRTL: boolean }).isRTL = true;
    mockDb.A = { mine: approved(5), image: { image: IMG_A, version: 5 } };
    await mount();
    await waitFor(() => expect(avatar()).toBeTruthy());
    const st = StyleSheet.flatten(screen.getByTestId("profile-tab-avatar", H).props.style) as Record<string, unknown>;
    for (const k of Object.keys(st)) expect(k).not.toMatch(/left|right|start|end/i);
  });
});
