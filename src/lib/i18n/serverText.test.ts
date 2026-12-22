import { describe, expect, it } from "vitest";
import { PUSH_TEXTS, ANDROID_CHANNEL_BY_TEXT, toExpoMessage, type Claimed } from "../push/expo";
import { runPushSender } from "../push/sender";
import { emailFor, CHAT_EMAIL_SUBJECT } from "../notifyEmail";
import { PUSH_TEXTS_AR, arabicOffered, noticeText } from "./serverText";

const job = (over: Partial<Claimed> = {}): Claimed => ({ job_id: 1, token: "ExponentPushToken[abcdefgh]", platform: "android", title: "MatchSlot",
  body: "You have a booking update.", data: { t: "n" }, ttl: 86400, collapse: null, badge: null, ...over });

describe("server texts in Arabic (draft 0169)", () => {
  it("every push text has exactly one Arabic version; nothing else", () => {
    expect(Object.keys(PUSH_TEXTS_AR).sort()).toEqual([...PUSH_TEXTS].sort());
    for (const v of Object.values(PUSH_TEXTS_AR)) expect(v).toMatch(/^[\u0600-\u06FF\s.]+$/);
  });
  it("Arabic only where this server offers it", () => {
    expect(arabicOffered(undefined)).toBe(false);
    expect(arabicOffered("en")).toBe(false);
    expect(arabicOffered("en,ar")).toBe(true);
  });
  it("a push in Arabic keeps the English check and the English channel; the text shown is Arabic", () => {
    const en = toExpoMessage(job()), ar = toExpoMessage(job({ language: "ar" }));
    expect(en.body).toBe("You have a booking update.");
    expect(ar.body).toBe(PUSH_TEXTS_AR["You have a booking update."]);
    expect(ar.channelId).toBe(ANDROID_CHANNEL_BY_TEXT["You have a booking update."]);
    expect(ar.title).toBe("MatchSlot");
    expect(() => toExpoMessage(job({ language: "ar", body: "Anything else" }))).toThrow("push_text_refused");
  });
  it("the sender asks for languages only when Arabic is offered, and a failed answer leaves English", async () => {
    const sent: unknown[] = [];
    const calls: string[] = [];
    let claimed = false;
    const db = { rpc: async (fn: string) => {
      calls.push(fn);
      if (fn === "push_prepare") return { data: [{ events: 0, notice_jobs: 1, chat_jobs: 0, syncs: 0, busy: false }], error: null };
      if (fn === "claim_push_work") { if (claimed) return { data: [], error: null }; claimed = true; return { data: [job()], error: null }; }
      if (fn === "push_languages") return { data: null, error: { code: "PGRST202" } };   // a server without 0169
      return { data: [], error: null };
    } };
    const post = async (_u: string, body: unknown) => { sent.push(body); return { status: 200, json: { data: [{ status: "ok", id: "t1" }] } }; };
    await runPushSender(db, post, async () => {}, { arabic: true, budgetMs: 1000 });
    expect(calls).toContain("push_languages");
    expect(JSON.stringify(sent)).toContain("You have a booking update.");
    calls.length = 0; claimed = false;
    await runPushSender(db, post, async () => {}, { budgetMs: 1000 });
    expect(calls).not.toContain("push_languages");
  });
  it("notice e-mails: Arabic text, Arabic chrome; a chat notice still never carries the message", () => {
    const n = { id: "1", email: "a@example.test", name: null, kind: "booking_confirmed", match_id: null,
      body: "Your booking at Batroun Club, Padel 1, Wed 30 Dec, 09:00–10:00 is confirmed. Pay $20 at the club." };
    const ar = emailFor(n, "https://matchslot.app", "ar");
    expect(ar.text).toContain("مؤكَّد");
    expect(ar.text).toContain("افتح: https://matchslot.app/notifications");
    expect(emailFor(n, "https://matchslot.app").text).toContain("Open: https://matchslot.app/notifications");
    const chat = emailFor({ ...n, kind: "match_message", body: "secret words" }, "https://matchslot.app", "ar");
    expect(chat.text).not.toContain("secret");
    expect(chat.subject).not.toBe(CHAT_EMAIL_SUBJECT);
    expect(noticeText("Unknown English sentence here", "ar")).toBe("Unknown English sentence here");
  });
});
