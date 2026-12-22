/**
 * A walk-in's privacy removal on the phone (Paul 22 Dec: club parity, "particular attention to accidental deletion of
 * customer data"). The screen's safeguards; the database's own refusals are proven on a real database in localdbCr3.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
let mockId = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `attempt-${++mockId}` }));
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { RemoveGuest } from "../components/desk/RemoveGuest";
import type { CustomerBooking } from "../lib/desk/types";

const rpc = supabase.rpc as unknown as jest.Mock;
const visit = (id: string, extra: Partial<CustomerBooking> = {}) => ({ booking_id: id, court: "Court 1", start_at: "2026-11-01T10:00:00Z", end_at: "2026-11-01T11:00:00Z",
  status: "confirmed", source: "staff", attendance: "arrived", upcoming: false, ...extra }) as CustomerBooking;
const visits = [visit("b-old"), visit("b-older"), visit("b-ahead", { upcoming: true }), visit("b-pending", { status: "pending" })];
const draw = async (onDone = jest.fn()) => render(<RemoveGuest club="club-1" visits={visits} label={(b) => `visit ${b.booking_id}`} onDone={onDone} />);
const press = (id: string) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
const disabled = () => screen.getByTestId("remove-guest-send").props.accessibilityState.disabled;

beforeEach(() => { rpc.mockReset(); jest.restoreAllMocks(); });

it("is closed until asked for; upcoming and unfinished bookings are never offered; nothing is pre-ticked", async () => {
  await draw();
  expect(screen.queryByTestId("remove-guest")).toBeNull();
  await press("remove-guest-open");
  expect(screen.getByTestId("remove-guest-booking-b-old")).toBeTruthy();
  expect(screen.getByTestId("remove-guest-booking-b-older")).toBeTruthy();
  expect(screen.queryByTestId("remove-guest-booking-b-ahead")).toBeNull();
  expect(screen.queryByTestId("remove-guest-booking-b-pending")).toBeNull();
  expect(screen.getByTestId("remove-guest-booking-b-old").props.accessibilityState.checked).toBe(false);
  expect(disabled()).toBe(true);
});

it("needs a ticked booking, an identity check and the confirmation; then a final can't-be-undone dialog; Cancel sends nothing", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  await draw();
  await press("remove-guest-open");
  await press("remove-guest-booking-b-old");
  expect(disabled()).toBe(true);
  await press("remove-guest-identity-seen_in_person");
  expect(disabled()).toBe(true);
  await press("remove-guest-confirm");
  expect(disabled()).toBe(false);
  await press("remove-guest-send");
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][0]).toBe("Remove their details?");
  expect(String(alert.mock.calls[0][1])).toMatch(/1 booking.*can't be undone/);
  const buttons = alert.mock.calls[0][2]!;
  await act(async () => { buttons.find((b) => b.style === "cancel")!.onPress?.(); });
  expect(rpc).not.toHaveBeenCalled();
});

it("sends exactly the ticked bookings with codes only, shows the reference, and re-reads", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  rpc.mockResolvedValue({ data: { bookings: 1, reference: "RM-7" }, error: null });
  const onDone = jest.fn();
  await draw(onDone);
  await press("remove-guest-open");
  await press("remove-guest-booking-b-old");
  await press("remove-guest-booking-b-older");
  await press("remove-guest-booking-b-older");   // unticked again
  await press("remove-guest-identity-called_back_on_booking_phone");
  await press("remove-guest-confirm");
  await press("remove-guest-send");
  await act(async () => { alert.mock.calls[0][2]!.find((b) => b.style === "destructive")!.onPress?.(); });
  await waitFor(() => expect(screen.getByTestId("remove-guest-done")).toBeTruthy());
  expect(rpc).toHaveBeenCalledTimes(1);
  const [fn, args] = rpc.mock.calls[0];
  expect(fn).toBe("club_remove_guest_details");
  expect(args).toEqual({ p_club: "club-1", p_bookings: ["b-old"], p_reason: "asked_at_desk", p_identity: "called_back_on_booking_phone", p_request: expect.stringMatching(/^attempt-/) });
  expect(screen.getByTestId("remove-guest-done").props.children).toMatch(/1 booking.*RM-7/);
  expect(onDone).toHaveBeenCalled();
});

it("a refusal is shown in words and nothing is reported as removed", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  rpc.mockResolvedValue({ data: null, error: { message: "money_open" } });
  await draw();
  await press("remove-guest-open");
  await press("remove-guest-booking-b-old");
  await press("remove-guest-identity-seen_in_person");
  await press("remove-guest-confirm");
  await press("remove-guest-send");
  await act(async () => { alert.mock.calls[0][2]!.find((b) => b.style === "destructive")!.onPress?.(); });
  await waitFor(() => expect(screen.getByTestId("remove-guest-error")).toBeTruthy());
  expect(screen.getByTestId("remove-guest-error").props.children).toMatch(/owes money/);
  expect(screen.queryByTestId("remove-guest-done")).toBeNull();
});
