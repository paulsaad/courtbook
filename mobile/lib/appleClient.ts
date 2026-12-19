import * as Application from "expo-application";

/**
 * 19 Dec (Main, Apple two client IDs): the Apple routes may be told which bundle this app is ({ client }), so the server
 * exchanges the code with that identifier only. The staging app is app.matchslot.mobile.staging; the closed-test build
 * uses the live bundle app.matchslot.mobile on the same staging server. Without it the server tries its configured IDs in
 * order (older apps). Only a plausible bundle ID is sent; the server still checks it against its configuration.
 */
const BUNDLE = /^app\.matchslot\.mobile(\.staging)?$/;
export function withAppleClient<T extends Record<string, string>>(body: T, id: string | null | undefined = Application.applicationId): T & { client?: string } {
  return typeof id === "string" && BUNDLE.test(id) ? { ...body, client: id } : body;
}
