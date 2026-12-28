// 26 Dec UX (slice 6, club details): the club's place line names the town once.
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { placeParts } from "../components/ClubInfoView";

describe("placeParts", () => {
  it("drops the town when the address already names it (any case, whole word)", () => {
    expect(placeParts("Main road, Batroun", "Batroun")).toEqual(["Main road, Batroun"]);
    expect(placeParts("main road, batroun", "Batroun")).toEqual(["main road, batroun"]);
    expect(placeParts("Batroun, near the port", "Batroun")).toEqual(["Batroun, near the port"]);
  });
  it("keeps the town when the address does not name it, or names it only inside another word", () => {
    expect(placeParts("Main road", "Batroun")).toEqual(["Main road", "Batroun"]);
    expect(placeParts("Batrounville street", "Batroun")).toEqual(["Batrounville street", "Batroun"]);
    expect(placeParts("Rue Mina (Tripoli)", "El Mina")).toEqual(["Rue Mina (Tripoli)", "El Mina"]);
  });
  it("one side missing or blank", () => {
    expect(placeParts(null, "Koura")).toEqual(["Koura"]);
    expect(placeParts("  ", "Koura")).toEqual(["Koura"]);
    expect(placeParts("Main road", null)).toEqual(["Main road"]);
    expect(placeParts(null, null)).toEqual([]);
  });
  it("a town with regex characters is matched literally", () => {
    expect(placeParts("Road (A.B.)", "A.B.")).toEqual(["Road (A.B.)"]);
    expect(placeParts("Road AxB", "A.B")).toEqual(["Road AxB", "A.B"]);
  });
});
