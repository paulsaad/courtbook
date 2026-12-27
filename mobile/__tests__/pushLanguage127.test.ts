/** A7 (27 Dec): the phone's language reaches the server after a bind/heartbeat; never for another owner. */
import { sendPushLanguage, __resetPushLanguage } from "../lib/push/language";
beforeEach(() => __resetPushLanguage());
const ok = jest.fn(async () => ({ data: true, error: null }));
it("sent once per owner, installation and language in a run", async () => {
  const set = jest.fn(async () => ({ data: true, error: null }));
  expect(await sendPushLanguage(set, "A", "i1", "ar", () => true)).toBe("sent");
  expect(await sendPushLanguage(set, "A", "i1", "ar", () => true)).toBe("skipped");
  expect(set).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledWith({ p_installation: "i1", p_lang: "ar" });
  expect(await sendPushLanguage(set, "B", "i1", "ar", () => true)).toBe("sent");   // account switch: sent again for B
});
it("not sent when the account changed before the call", async () => {
  expect(await sendPushLanguage(ok, "A", "i1", "en", () => false)).toBe("skipped");
});
it("an old server (PGRST202 / 42883) is skipped quietly; other failures retry later", async () => {
  expect(await sendPushLanguage(async () => ({ data: null, error: { code: "PGRST202" } }), "A", "i1", "ar", () => true)).toBe("unsupported");
  expect(await sendPushLanguage(async () => ({ data: null, error: { code: "42883" } }), "A", "i1", "ar", () => true)).toBe("unsupported");
  expect(await sendPushLanguage(async () => ({ data: null, error: { code: "500" } }), "A", "i1", "ar", () => true)).toBe("failed");
  expect(await sendPushLanguage(async () => { throw new Error("offline"); }, "A", "i1", "ar", () => true)).toBe("failed");
  expect(await sendPushLanguage(async () => ({ data: false, error: null }), "A", "i1", "ar", () => true)).toBe("failed");
  const set = jest.fn(async () => ({ data: true, error: null }));
  expect(await sendPushLanguage(set, "A", "i1", "ar", () => true)).toBe("sent");   // retried after failures
});
