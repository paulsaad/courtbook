// @vitest-environment jsdom
/** PR-9b: the cancellation notice offers a way to tell the club when it asks the player to. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: vi.fn() }) }));

import CancelButton from "./CancelButton";

const base = { bookingId: "b1", cutoffHours: 6, cutoffLabel: "Fri 28 Nov 12:00", clubInfoHref: "/club/test/info" };
afterEach(cleanup);

describe("cancellation notice: a way to tell the club (PR-9b)", () => {
  it("pay at the club, inside the cutoff, a callable club phone: Call the club dials it", () => {
    render(<CancelButton {...base} freeCancel={false} nothingPaid clubPhone="+9616123456" />);
    expect(screen.getByText(/Please tell the club\.$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Call the club" }).getAttribute("href")).toBe("tel:+9616123456");
    expect(screen.queryByRole("link", { name: "Club info" })).toBeNull();
  });
  it("no callable phone: a link to the club's Info page", () => {
    render(<CancelButton {...base} freeCancel={false} nothingPaid clubPhone={null} />);
    expect(screen.getByRole("link", { name: "Club info" }).getAttribute("href")).toBe("/club/test/info");
    expect(screen.queryByRole("link", { name: "Call the club" })).toBeNull();
  });
  it("still free to cancel: neither", () => {
    render(<CancelButton {...base} freeCancel nothingPaid clubPhone="+9616123456" />);
    expect(screen.queryByRole("link", { name: /Call club|Club info/ })).toBeNull();
  });
  it("paid in the app, inside the cutoff (the notice does not ask to tell the club): neither", () => {
    render(<CancelButton {...base} freeCancel={false} clubPhone="+9616123456" />);
    expect(screen.queryByText(/please tell the club/i)).toBeNull();
    expect(screen.queryByRole("link", { name: /Call club|Club info/ })).toBeNull();
  });
});

// 5 Dec (as the app's feeCancelNote): a fee payment record existing is not proof the fee was taken. "The $1.00 booking
// fee is not refunded" only for a fee recorded as paid; otherwise only the rule is stated, never a claim it was taken.
import { fireEvent } from "@testing-library/react";
import { FEE_RULE } from "./CancelButton";
describe("booking fee words at cancel: a claim only for a paid fee", () => {
  it("paid: the fee is not refunded, before and in the confirmation", () => {
    render(<CancelButton {...base} freeCancel keptFee={1} feePaid />);
    expect(screen.getByText("Free to cancel the court before Fri 28 Nov 12:00. The $1.00 booking fee is not refunded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(screen.getByText(/^The \$1\.00 booking fee is not refunded when you cancel; the court was never paid through MatchSlot\./)).toBeTruthy();
  });
  it("not recorded as paid (pending, failed, refund due…): no claim that a fee was taken; the rule only", () => {
    render(<CancelButton {...base} freeCancel keptFee={1} />);
    expect(screen.getByText("Free to cancel the court before Fri 28 Nov 12:00.")).toBeTruthy();
    expect(screen.queryByText(/\$1\.00/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(screen.getByRole("alertdialog").textContent).toContain(`The court was never paid through MatchSlot. ${FEE_RULE}`);
    expect(screen.queryByText(/refunded in full/)).toBeNull();
  });
});
