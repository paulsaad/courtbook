// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { codeKeyFromEnv, codeMac, fromBytea, isCode, newCode, newNonce, sessionOfToken, toBytea } from "./code";
import { deletionCodeEmail, SUBJECT } from "./codeMail";

const KEY = Buffer.from("k".repeat(32), "utf8");
const U = "11111111-2222-4333-8444-555555555555", S = "66666666-7777-4888-9999-000000000000";

describe("deletion code (draft 0172)", () => {
  it("the MAC is exactly the database's formula: a vector computed by Postgres pgcrypto hmac()", () => {
    // select encode(hmac(convert_to('account_deletion|<U>|<S>|','UTF8') || decode('000102..0f','hex') || convert_to('|042517','UTF8'),
    //                    convert_to(repeat('k',32),'UTF8'), 'sha256'), 'hex')
    const nonce = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
    expect(codeMac(KEY, U, S, nonce, "042517").toString("hex")).toBe("96a55495519c71e258412b63c7aae4b971c418257f04650ad95b7cd72799cb2f");
  });
  it("the MAC changes with every bound field: account, session, nonce, code, key", () => {
    const n = Buffer.alloc(16, 1), base = codeMac(KEY, U, S, n, "123456").toString("hex");
    expect(codeMac(KEY, S, S, n, "123456").toString("hex")).not.toBe(base);
    expect(codeMac(KEY, U, U, n, "123456").toString("hex")).not.toBe(base);
    expect(codeMac(KEY, U, S, Buffer.alloc(16, 2), "123456").toString("hex")).not.toBe(base);
    expect(codeMac(KEY, U, S, n, "123457").toString("hex")).not.toBe(base);
    expect(codeMac(Buffer.from("j".repeat(32)), U, S, n, "123456").toString("hex")).not.toBe(base);
  });
  it("codes are 6 digits (leading zeros kept), from the CSPRNG; nonces 16 bytes", () => {
    const codes = Array.from({ length: 2000 }, newCode);
    expect(codes.every(isCode)).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(1900);
    expect(newNonce().length).toBe(16);
    expect(isCode("12345")).toBe(false); expect(isCode("1234567")).toBe(false); expect(isCode("12a456")).toBe(false); expect(isCode(123456)).toBe(false);
  });
  it("the key: base64, at least 32 bytes, an id 1..1000; anything else means unavailable (fail closed)", () => {
    const b64 = Buffer.alloc(32, 7).toString("base64");
    expect(codeKeyFromEnv({ DELETION_CODE_KEY: b64 })?.id).toBe(1);
    expect(codeKeyFromEnv({ DELETION_CODE_KEY: b64, DELETION_CODE_KEY_ID: "2" })?.id).toBe(2);
    expect(codeKeyFromEnv({})).toBeNull();
    expect(codeKeyFromEnv({ DELETION_CODE_KEY: Buffer.alloc(31).toString("base64") })).toBeNull();
    expect(codeKeyFromEnv({ DELETION_CODE_KEY: b64, DELETION_CODE_KEY_ID: "0" })).toBeNull();
    expect(codeKeyFromEnv({ DELETION_CODE_KEY: b64, DELETION_CODE_KEY_ID: "1001" })).toBeNull();
  });
  it("bytea in and out; the session id only from a token's payload, never trusted for identity", () => {
    expect(fromBytea(toBytea(Buffer.from([1, 2, 255])))?.toString("hex")).toBe("0102ff");
    expect(fromBytea("0102")).toBeNull(); expect(fromBytea(null)).toBeNull();
    const tok = (p: object) => `h.${Buffer.from(JSON.stringify(p)).toString("base64url")}.s`;
    expect(sessionOfToken(tok({ session_id: S }))).toBe(S);
    expect(sessionOfToken(tok({ sub: U }))).toBeNull();
    expect(sessionOfToken(tok({ session_id: "x; drop" }))).toBeNull();
    expect(sessionOfToken("garbage")).toBeNull();
  });
  it("the e-mail: both languages, the code, the purpose, the 10 minutes, never sign-in, the published consequences", () => {
    const m = deletionCodeEmail("p@example.test", "004211");
    expect(m.subject).toBe(SUBJECT);
    expect(m.text).toContain("Your code: 004211"); expect(m.text).toContain("004211\u200E");
    expect(m.text).toMatch(/for 10 minutes/); expect(m.text).toMatch(/cannot be used to sign in/);
    expect(m.text).toMatch(/This cannot be undone/); expect(m.text).toContain("https://matchslot.app/delete-account");
    expect(m.text).toMatch(/never ask you for this code/); expect(m.text).toContain("لا يصلح لتسجيل الدخول");
    expect(m.text.indexOf("رمز التأكيد")).toBeLessThan(m.text.indexOf("Your code"));
  });
});
