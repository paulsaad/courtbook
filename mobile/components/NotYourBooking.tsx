import { router } from "expo-router";
import { Empty } from "./StateView";
import { OwnerReadError } from "../lib/myBookings";

/**
 * M1: what a booking link, a notification tap or a payment return shows when the booking is not the signed-in
 * account's own (or no longer exists: the same answer, so nothing reveals that another player's booking exists).
 * No booking details, no Cancel, no payment read: only the way back to the player's own bookings.
 */
export function NotYourBooking() {
  return (
    <Empty
      title="This booking isn't in your account"
      body="Only your own bookings are shown here. Check that you're signed in with the right account."
      action="Go to Bookings"
      onAction={() => router.dismissTo("/bookings")}
    />
  );
}

/** A server answer that named another account as the owner: refused as a whole, shown as not yours. */
export const isNotOwner = (e: unknown) => e instanceof OwnerReadError && e.reason === "not_owner";
