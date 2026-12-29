jest.mock("expo-application", () => ({ applicationId: "app.matchslot.mobile" }));
import { withAppleClient } from "../lib/appleClient";

describe("Apple client hint (19 Dec, Main's two client IDs)", () => {
  it("adds this app's bundle: live bundle (closed test) and staging bundle", () => {
    expect(withAppleClient({ authorizationCode: "c" })).toEqual({ authorizationCode: "c", client: "app.matchslot.mobile" });
    expect(withAppleClient({ method: "apple", code: "c", intent: "i" }, "app.matchslot.mobile.staging"))
      .toEqual({ method: "apple", code: "c", intent: "i", client: "app.matchslot.mobile.staging" });
  });
  it("sends nothing extra for an unknown or missing id (the server then tries its configured ids)", () => {
    expect(withAppleClient({ authorizationCode: "c" }, null)).toEqual({ authorizationCode: "c" });
    expect(withAppleClient({ authorizationCode: "c" }, "com.example.other")).toEqual({ authorizationCode: "c" });
    expect(withAppleClient({ authorizationCode: "c" }, "app.matchslot.mobile.evil")).toEqual({ authorizationCode: "c" });
  });
});
