// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
afterEach(cleanup);

/** 0.9.0 (Paul, 13 Dec): the single profile photo is in scope with uploads switched off; the page must say so clearly
 *  instead of offering a button that can only fail. */
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));
vi.stubEnv("NEXT_PUBLIC_PHOTO_UPLOADS", "");
const { default: ProfilePhoto, PHOTO_UPLOADS_OPEN, PHOTO_UNAVAILABLE } = await import("./ProfilePhoto");

describe("profile photo while uploads are switched off (0.9.0 default)", () => {
  it("the deployment default is closed", () => {
    expect(PHOTO_UPLOADS_OPEN).toBe(false);
  });
  it("no photo: initials and one line saying photos are not available yet; no Add a photo button", () => {
    const { container } = render(<ProfilePhoto userId="u" initials="RH" approved={null} />);
    expect(screen.getByTestId("photo-unavailable").textContent).toBe(PHOTO_UNAVAILABLE);
    expect(PHOTO_UNAVAILABLE).toBe("Profile photos are not available yet.");
    expect(screen.queryByText("Add photo")).toBeNull();
    expect(screen.queryByTestId("photo-first")).toBeNull();   // no consent lines while uploads are off
    expect(container.textContent).toContain("RH");
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual([PHOTO_UNAVAILABLE]);   // that line only
  });
  it("a photo already there (before a pause) can still be removed; no Change photo", () => {
    render(<ProfilePhoto userId="u" initials="RH" approved={3} />);
    expect(screen.getByText("Remove photo")).toBeTruthy();
    expect(screen.queryByText("Change photo")).toBeNull();
    expect(screen.queryByTestId("photo-unavailable")).toBeNull();
  });
});
