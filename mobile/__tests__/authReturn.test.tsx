/**
 * WP2.3 (3 Dec): Google sign-in's return. Only this app's exact return address is read; a code is exchanged only
 * after the person's own sign-in in this app (PKCE keeps the verifier on the phone, so a code from anywhere else, or
 * used twice, is refused by Supabase); a refusal is told as one.
 */
const mockExchange = jest.fn();
const mockOpen = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { auth: {
  signInWithOAuth: jest.fn(async () => ({ data: { url: "https://auth.example/authorize" }, error: null })),
  exchangeCodeForSession: (...a: unknown[]) => mockExchange(...a),
} } }));
jest.mock("expo-router", () => ({ router: { canGoBack: () => false, back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock("expo-apple-authentication", () => ({}));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: (...a: unknown[]) => mockOpen(...a) }));
jest.mock("../lib/authRedirect", () => ({ AUTH_REDIRECT_URL: "matchslot-staging://auth-callback" }));
jest.mock("../lib/appleAuth", () => ({ appleAvailable: async () => false, signInWithApple: jest.fn() }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
const mockReport = jest.fn();
jest.mock("../lib/diagnostics", () => ({ diagnose: (...a: unknown[]) => mockReport(...a) }));

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import SignIn from "../app/sign-in";
import { AUTH_RETURN_TEXT, readAuthReturn } from "../lib/authReturn";

const STAGING = "matchslot-staging://auth-callback";
const LIVE = "matchslot://auth-callback";
const CODE = "a1b2c3d4-e5f6-7890-abcd-ef0123456789";

describe("readAuthReturn", () => {
  it.each([
    ["staging callback with a code", `${STAGING}?code=${CODE}`, STAGING, { kind: "code", code: CODE }],
    ["live callback with a code", `${LIVE}?code=${CODE}`, LIVE, { kind: "code", code: CODE }],
    ["code after a trailing slash", `${STAGING}/?code=${CODE}`, STAGING, { kind: "code", code: CODE }],
    ["a staging callback presented to the live app", `${STAGING}?code=${CODE}`, LIVE, { kind: "wrong_place" }],
    ["a live callback presented to the staging app", `${LIVE}?code=${CODE}`, STAGING, { kind: "wrong_place" }],
    ["the old CourtBook scheme", `courtbook-staging://auth-callback?code=${CODE}`, STAGING, { kind: "wrong_place" }],
    ["another path of the right scheme", `matchslot-staging://auth-callbackx?code=${CODE}`, STAGING, { kind: "wrong_place" }],
    ["a deep link, not a callback", `matchslot-staging://match/1?code=${CODE}`, STAGING, { kind: "wrong_place" }],
    ["a website address", `https://evil.example/auth-callback?code=${CODE}`, STAGING, { kind: "wrong_place" }],
    ["no URL at all", undefined, STAGING, { kind: "wrong_place" }],
    ["no code", `${STAGING}`, STAGING, { kind: "no_code" }],
    ["an empty code", `${STAGING}?code=`, STAGING, { kind: "no_code" }],
    ["a malformed code", `${STAGING}?code=%3Cscript%3E`, STAGING, { kind: "no_code" }],
    ["malformed percent-encoding", `${STAGING}?code=%E0%A4%A`, STAGING, { kind: "no_code" }],
    ["refused on Google's page", `${STAGING}?error=access_denied&error_description=denied`, STAGING, { kind: "refused" }],
    ["an error in the fragment", `${STAGING}#error=server_error`, STAGING, { kind: "refused" }],
    ["an expired request", `${STAGING}?error_code=flow_state_expired`, STAGING, { kind: "refused" }],
    ["an error alongside a code: not used", `${STAGING}?code=${CODE}&error=access_denied`, STAGING, { kind: "refused" }],
  ])("%s", (_l, url, expected, out) => {
    expect(readAuthReturn(url as string | undefined, expected)).toEqual(out);
  });
});

describe("the sign-in screen", () => {
  beforeEach(() => jest.clearAllMocks());
  async function google(url: string) {
    mockOpen.mockResolvedValue({ type: "success", url });
    await render(<SignIn />);
    await fireEvent.press(await screen.findByText(/Continue with Google/i));
  }
  it("its own callback with a code: exchanged once", async () => {
    mockExchange.mockResolvedValue({ error: null });
    await google(`${STAGING}?code=${CODE}`);
    await waitFor(() => expect(mockExchange).toHaveBeenCalledWith(CODE));
    expect(mockExchange).toHaveBeenCalledTimes(1);
  });
  it("the live app's callback reaching the staging app: nothing exchanged, nobody signed in", async () => {
    await google(`${LIVE}?code=${CODE}`);
    expect(await screen.findByText(AUTH_RETURN_TEXT.failed)).toBeTruthy();
    expect(mockExchange).not.toHaveBeenCalled();
  });
  it("refused on Google's page: said plainly (not a configuration fault); nothing exchanged", async () => {
    await google(`${STAGING}?error=access_denied`);
    expect(await screen.findByText(AUTH_RETURN_TEXT.refused)).toBeTruthy();
    expect(screen.queryByText(/Redirect URLs/)).toBeNull();
    expect(mockExchange).not.toHaveBeenCalled();
  });
  it("a code Supabase won't exchange (expired, used, or not from this sign-in): not signed in", async () => {
    mockExchange.mockResolvedValue({ error: { message: "invalid flow state" } });
    await google(`${STAGING}?code=${CODE}`);
    expect(await screen.findByText(AUTH_RETURN_TEXT.failed)).toBeTruthy();
  });
  it("the browser closed by the person: nothing said, nothing exchanged", async () => {
    mockOpen.mockResolvedValue({ type: "cancel" });
    await render(<SignIn />);
    await fireEvent.press(await screen.findByText(/Continue with Google/i));
    await waitFor(() => expect(mockOpen).toHaveBeenCalled());
    expect(mockExchange).not.toHaveBeenCalled();
    expect(screen.queryByText(AUTH_RETURN_TEXT.failed)).toBeNull();
  });
});

describe("review of #196 (3 Dec): no configuration advice on the player's screen; a fixed diagnostic for support", () => {
  beforeEach(() => jest.clearAllMocks());
  async function google(url: string) {
    mockOpen.mockResolvedValue({ type: "success", url });
    await render(<SignIn />);
    await fireEvent.press(await screen.findByText(/Continue with Google/i));
  }
  it("right address, no code: plain words, nothing about Supabase or redirect lists; one diagnostic", async () => {
    await google(STAGING);
    expect(await screen.findByText(AUTH_RETURN_TEXT.unfinished)).toBeTruthy();
    expect(screen.queryByText(/Supabase|Redirect|auth-callback|matchslot-staging/i)).toBeNull();
    expect(mockReport).toHaveBeenCalledWith("google_return_no_code");
    expect(mockExchange).not.toHaveBeenCalled();
  });
  it("another address: plain words and a diagnostic that carries no address or code", async () => {
    await google(`${LIVE}?code=${CODE}`);
    expect(await screen.findByText(AUTH_RETURN_TEXT.failed)).toBeTruthy();
    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(mockReport.mock.calls[0]).toEqual(["google_return_wrong_place"]);
  });
  it("refused by the person: no diagnostic (nothing is wrong)", async () => {
    await google(`${STAGING}?error=access_denied`);
    expect(await screen.findByText(AUTH_RETURN_TEXT.refused)).toBeTruthy();
    expect(mockReport).not.toHaveBeenCalled();
  });
  it("no player-facing Google text mentions configuration", () => {
    for (const t of Object.values(AUTH_RETURN_TEXT)) expect(t).not.toMatch(/Supabase|Redirect|URL|allow list/i);
  });
});
