import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { TICK_TOKEN_WINDOW_S, tickTokenMac, tickTokenMatches } from "./tickToken";

const S = "k".repeat(40);
const now = 1_800_000_000;
const tok = (e: number, k = S) => `Bearer v1.${e}.${tickTokenMac(k, e)}`;

describe("push tick token (0158; staging run #401)", () => {
  it("is HMAC-SHA256 of 'matchslot-push-send.<seconds>' keyed with the secret (RFC 2104; RFC 4231 case 2 for the primitive)", () => {
    // RFC 4231 test case 2, through the same primitive the token uses
    expect(createHmac("sha256", "Jefe").update("what do ya want for nothing?").digest("hex"))
      .toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    expect(tickTokenMac(S, now)).toBe(createHmac("sha256", S).update(`matchslot-push-send.${now}`).digest("hex"));
  });
  it("accepts a fresh token within the window, either side", () => {
    expect(tickTokenMatches(tok(now), S, now)).toBe("ok");
    expect(tickTokenMatches(tok(now - TICK_TOKEN_WINDOW_S), S, now)).toBe("ok");
    expect(tickTokenMatches(tok(now + TICK_TOKEN_WINDOW_S), S, now)).toBe("ok");
  });
  it("refuses stale, future, other-secret, forged, malformed tokens and the bare secret", () => {
    expect(tickTokenMatches(tok(now - TICK_TOKEN_WINDOW_S - 1), S, now)).toBe("no");
    expect(tickTokenMatches(tok(now + TICK_TOKEN_WINDOW_S + 1), S, now)).toBe("no");
    expect(tickTokenMatches(tok(now, "x".repeat(40)), S, now)).toBe("no");
    expect(tickTokenMatches(`Bearer v1.${now}.${"a".repeat(64)}`, S, now)).toBe("no");
    expect(tickTokenMatches(`Bearer v1.${now}.${tickTokenMac(S, now).toUpperCase()}`, S, now)).toBe("no");
    expect(tickTokenMatches(`Bearer ${S}`, S, now)).toBe("no");
    expect(tickTokenMatches(null, S, now)).toBe("no");
    expect(tickTokenMatches(tok(now), undefined, now)).toBe("no");
  });
  it("a token says nothing of the secret: it never contains it", () => {
    expect(tok(now)).not.toContain(S);
  });
});
