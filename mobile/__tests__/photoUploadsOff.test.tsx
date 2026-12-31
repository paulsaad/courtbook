/**
 * 0.9.0 (Paul, 13 Dec): the single-player avatar ships, photo UPLOADS stay off until staging qualification and his
 * explicit activation. Off: no camera mark, no Add/Change control and no picker; the sheet says the website's words
 * "Profile photos are not available yet."; an existing photo can still be removed; distributed builds and updates
 * refuse the switch while the release does not approve "photos".
 */
delete process.env.EXPO_PUBLIC_PHOTO_UPLOADS;
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A" } } }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ProfilePhotoHeader, ProfilePhotoActions } from "../components/ProfilePhoto";
import { PHOTOS_UNAVAILABLE, photoUploadsOn } from "../lib/photoSwitch";
import { checkBuildEnv, forbiddenFromRequirements } from "../config/buildGuard";

const row = (o: object) => ({ state: "none", approved_version: null, pending_version: null, declined_version: null, declined_at: null, ...o });
function server(my: object[]) {
  mockRpc.mockImplementation(async (fn: string) => (fn === "my_photo" ? { data: my, error: null } : fn === "player_photo" ? { data: [{ image: "\\x52494646", version: 5 }], error: null } : { data: null, error: null }));
}
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const ui = (client: QueryClient) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}>
    <QueryClientProvider client={client}><ProfilePhotoHeader userId="A" name="Rana Khoury" avatarStyle={{ width: 60, height: 60 }} /></QueryClientProvider>
  </SafeAreaProvider>
);

it("off by default (no switch in the bundle)", () => {
  expect(photoUploadsOn()).toBe(false);
  expect(PHOTOS_UNAVAILABLE).toBe("Profile photos are not available yet.");
});

it("Profile header: initials avatar, no camera mark; the sheet says photos are not available yet and offers no upload", async () => {
  server([row({ state: "none" })]);
  await render(ui(qc()));
  expect(screen.queryByTestId("profile-photo-camera")).toBeNull();
  await waitFor(() => expect(screen.getByTestId("profile-photo-open").props.accessibilityLabel).toBe("Profile photo"));
  await act(async () => { fireEvent.press(screen.getByTestId("profile-photo-open")); });
  expect(screen.getByText(PHOTOS_UNAVAILABLE)).toBeTruthy();
  expect(screen.queryByTestId("photo-choose")).toBeNull();
  expect(screen.queryByText("Add photo")).toBeNull();
});

it("an existing photo can still be removed (privacy), but not changed", async () => {
  server([row({ state: "approved", approved_version: 5 })]);
  await render(<QueryClientProvider client={qc()}><ProfilePhotoActions userId="A" /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByTestId("photo-remove")).toBeTruthy());
  expect(screen.queryByTestId("photo-choose")).toBeNull();
  expect(screen.getByText(PHOTOS_UNAVAILABLE)).toBeTruthy();
});

it("photos approved for staging, the closed test (18 Dec) and the live app (Paul, 29 Dec: on at launch, subject to production verification); a value other than 1 is refused", () => {
  expect(forbiddenFromRequirements()).not.toContain("EXPO_PUBLIC_PHOTO_UPLOADS");
  const req = JSON.parse(readFileSync(join(__dirname, "..", "release", "requirements.json"), "utf8"));
  expect(req.approvedFeatures.photos).toBe(true);
  expect(req.approvedFeatureApps.photos).toEqual(["staging", "closedtest", "live"]);
  const staging = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: "https://pwznauyioqykdwodwpvx.supabase.co" };
  expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PHOTO_UPLOADS: "1" })).toBeNull();
  expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PHOTO_UPLOADS: "true" })).toThrow(/reads only "1"/);
  const closed = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: "android", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: staging.EXPO_PUBLIC_SUPABASE_URL };
  expect(checkBuildEnv({ ...closed, EXPO_PUBLIC_PHOTO_UPLOADS: "1" })).toBeNull();
  for (const prof of ["pilot", "production", "preview"]) {
    const live = { EAS_BUILD: "true", EAS_BUILD_PROFILE: prof, EXPO_PUBLIC_SUPABASE_URL: "https://lgujfbwunokobjxlvpuf.supabase.co" };
    expect(checkBuildEnv({ ...live, EXPO_PUBLIC_PHOTO_UPLOADS: "1" })).toBeNull();
    expect(() => checkBuildEnv({ ...live, EXPO_PUBLIC_PHOTO_UPLOADS: "true" })).toThrow(/reads only "1"/);
  }
  // the live and pilot apps: refused by the feature scope, shared by the build and update guards
  expect(readFileSync(join(__dirname, "..", "scripts", "ota-guard.mjs"), "utf8")).toMatch(/featureScopeProblem/);
});
