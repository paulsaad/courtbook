/**
 * 16 Dec (reviewer): an approved application takes an owner of SEVERAL clubs to the newly approved club, not to the
 * club they had open. Club mode selects only a club in the memberships the server just returned.
 */
const mockNav = { replace: jest.fn(), push: jest.fn(), params: {} as Record<string, string> };
const mockDesk = { selectClub: jest.fn(), memberships: [] as { club_id: string; name: string; slug: string; rank: string }[], membershipsState: "ok", club: null as unknown, account: "u-1", useSample: false, sampleAvailable: false };
jest.mock("expo-router", () => ({ useRouter: () => mockNav, useLocalSearchParams: () => mockNav.params, Redirect: ({ href }: { href: string }) => { mockNav.replace(`redirect:${href}`); return null; } }));
jest.mock("../lib/desk/context", () => ({ useDesk: () => mockDesk }));
jest.mock("../lib/clubInfo", () => ({ useClubLogos: () => ({ data: new Map() }) }));
jest.mock("../lib/desk/sampleBundle", () => ({ sampleText: null }));
import { render, screen } from "@testing-library/react-native";
import DeskEntry from "../app/desk/index";

const OLD = { club_id: "tripoli", name: "Tripoli Courts", slug: "tripoli", rank: "owner" };
const NEW = { club_id: "new-club", name: "Batroun Padel", slug: "batroun-padel", rank: "owner" };
beforeEach(() => { mockNav.replace.mockReset(); mockDesk.selectClub.mockReset(); mockDesk.club = OLD; mockDesk.membershipsState = "ok"; });

it("?club= the approved club: selects it and opens its overview (owner of two clubs, the other one open)", async () => {
  mockDesk.memberships = [OLD, NEW]; mockNav.params = { club: "new-club" };
  await render(<DeskEntry />);
  expect(mockDesk.selectClub).toHaveBeenCalledWith("new-club");
  expect(mockNav.replace).toHaveBeenCalledWith("/desk/overview");
});

it("a club the server did not return is never selected: the list is shown", async () => {
  mockDesk.memberships = [OLD, NEW]; mockNav.params = { club: "someone-elses-club" };
  await render(<DeskEntry />);
  expect(mockDesk.selectClub).not.toHaveBeenCalled();
  expect(screen.getByText("Choose a club")).toBeTruthy();
});

it("while the memberships are being read, nothing is selected", async () => {
  mockDesk.memberships = []; mockDesk.membershipsState = "loading"; mockNav.params = { club: "new-club" };
  await render(<DeskEntry />);
  expect(mockDesk.selectClub).not.toHaveBeenCalled();
});
