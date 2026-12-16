import { scopedAccount } from "./backendIdentity";

/**
 * Every per-account storage key the app keeps, in one dependency-free module (closed test, 16 Dec): the keys carry the
 * database as well as the account (lib/backendIdentity.ts). The `legacy` forms are the keys before that change.
 */
const RESERVATION = "courtbook.pending-reservation.v1.";
const PAYMENT = "courtbook.fee-payment.v1.";
const UNVERIFIED = "courtbook.unverified-bookings.v1.";
const legacyId = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "");

export const reservationKey = (userId: string, ref?: string) => `${RESERVATION}${scopedAccount(userId, ref)}`;
export const paymentKey = (userId: string, ref?: string) => `${PAYMENT}${scopedAccount(userId, ref)}`;
export const unverifiedRecordKey = (userId: string, ref?: string) => `${UNVERIFIED}${scopedAccount(userId, ref)}`;
export const welcomeKey = (userId: string, ref?: string) => `welcome-done-${scopedAccount(userId, ref)}`;
export const closingMarkerKey = (userId: string, ref?: string) => `courtbook.closing.v1.${scopedAccount(userId, ref)}`;
export const closingIndexKey = (ref: string) => `courtbook.closing-index.v1.${ref}`;

export const legacy = {
  reservation: (userId: string) => `${RESERVATION}${userId}`,
  payment: (userId: string) => `${PAYMENT}${userId}`,
  unverified: (userId: string) => `${UNVERIFIED}${userId}`,
  welcome: (userId: string) => `welcome-done-${legacyId(userId)}`,
};

/** The records of one account on one database (chunked = ChunkedSecureStore, plain = SecureStore). */
export function accountKeys(userId: string, ref?: string) {
  return { chunked: [reservationKey(userId, ref), paymentKey(userId, ref), unverifiedRecordKey(userId, ref)], plain: [welcomeKey(userId, ref)] };
}
export function legacyAccountKeys(userId: string) {
  return { chunked: [legacy.reservation(userId), legacy.payment(userId), legacy.unverified(userId)], plain: [legacy.welcome(userId)] };
}
