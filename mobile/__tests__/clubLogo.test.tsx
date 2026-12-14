/**
 * WS3 (13 Dec): club logos. Uploaded on the website (club_media kind 'logo'); the app never asked for them, so none
 * showed. Now: one read per list, the logo on a white tile, the club's initials when there is none or it fails to load.
 */
import { act, render, screen } from "@testing-library/react-native";
import { View } from "react-native";
jest.mock("expo-image", () => {
  const { View: V } = jest.requireActual("react-native");
  return { Image: (p: { testID?: string; onError?: () => void; source: { uri: string } }) => <V testID={p.testID ?? "img"} accessibilityHint={p.source?.uri} {...{ onError: p.onError }} /> };
});
jest.mock("../lib/supabase", () => ({ supabase: {}, supabaseOrigin: "https://p.supabase.co" }));
import { ClubLogo, ClubThumb, clubInitials } from "../components/ClubLogo";
import { imageUrl } from "../lib/clubInfo";
const H = { includeHiddenElements: true };   // the tiles are hidden from screen readers by design

describe("club initials (the fallback)", () => {
  it.each([
    ["Batroun Padel & Tennis Club", "BP"],
    ["Tripoli Sports Center", "TS"],
    ["The Club", "•"],
    ["Club Al Mina", "M"],
    ["نادي البترون", "نا"],
    ["", "•"],
  ])("%s → %s", (name, want) => expect(clubInitials(name)).toBe(want));
});

describe("ClubLogo", () => {
  it("draws the uploaded logo when there is one", async () => {
    await render(<ClubLogo name="Batroun Padel" uri="https://x/storage/v1/object/public/club-media/b/logo.png" />);
    expect(screen.getByTestId("club-logo-image", H)).toBeTruthy();
    expect(screen.queryByTestId("club-logo-initials", H)).toBeNull();
  });
  it("no logo: the club's initials", async () => {
    await render(<ClubLogo name="Chekka Racquet Club" uri={null} />);
    expect(screen.getByText("CR", H)).toBeTruthy();
  });
  it("a logo that fails to load falls back to the initials (never an empty box)", async () => {
    await render(<ClubLogo name="Amioun Tennis" uri="https://x/broken.png" />);
    await act(async () => { screen.getByTestId("club-logo-image", H).props.onError(); });
    expect(screen.getByText("AT", H)).toBeTruthy();
  });
  it("is hidden from screen readers (the name is written beside it)", async () => {
    await render(<View><ClubLogo name="Amioun Tennis" uri={null} /></View>);
    const tile = screen.getByTestId("club-logo", { includeHiddenElements: true });
    expect(tile.props.accessible).toBe(false);
    expect(tile.props.importantForAccessibility).toBe("no-hide-descendants");
  });
});

describe("ClubThumb (Courts list, map preview)", () => {
  it("cover + logo: the cover with the logo in its corner", async () => {
    await render(<ClubThumb name="Batroun" cover="https://x/c.jpg" logo="https://x/l.png" />);
    expect(screen.getByTestId("club-thumb", H)).toBeTruthy();
    expect(screen.getByTestId("club-thumb-badge-image", H)).toBeTruthy();
  });
  it("no cover: the logo fills the square; neither: the initials", async () => {
    const r = await render(<ClubThumb name="Chekka Racquet" cover={null} logo="https://x/l.png" />);
    expect(screen.getByTestId("club-thumb-logo-image", H)).toBeTruthy();
    await r.rerender(<ClubThumb name="Chekka Racquet" cover={null} logo={null} />);
    expect(screen.getByText("CR", H)).toBeTruthy();
  });
  it("a cover that fails to load gives way to the logo", async () => {
    await render(<ClubThumb name="Batroun" cover="https://x/broken.jpg" logo={null} />);
    await act(async () => { screen.getByTestId("img", H).props.onError(); });
    expect(screen.getByText("B", H)).toBeTruthy();
  });
});

describe("where the logo comes from", () => {
  it("a stored logo is read from the public club-media bucket, as covers and gallery are", () => {
    expect(imageUrl({ path: "batroun/logo.png", external_url: null }, "https://p.supabase.co")).toBe("https://p.supabase.co/storage/v1/object/public/club-media/batroun/logo.png");
  });
});
