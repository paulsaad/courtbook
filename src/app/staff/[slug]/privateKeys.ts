/** Paul's P2 (12 Dec): the private search cookie's names and lifetime (shared by the action and the pages). */
export type Area = "customers" | "bookings";
export const PRIVATE_MAX_AGE = 30 * 60;
export const cookieName = (area: Area, k: "q" | "c") => `ms_${area}_${k}`;
