/**
 * WS4 (device test 12 Dec): with online payment off (in the app and on the website), no player-facing payment message
 * may send the player to the website or promise the next update. The website's own sentence for the same state
 * (shared/types.ts payments_not_configured) sends the player to the club's desk; the app says the same.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ONLINE_PAYMENT_UNAVAILABLE, ONLINE_PAYMENT_UNAVAILABLE_LABEL, reserveButton } from "../lib/reserveButton";
import { ERRORS as SHARED } from "../shared/types";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const PLAYER_PAYMENT_FILES = ["app/club/[id].tsx", "app/pay/[id].tsx", "lib/reserveButton.ts", "lib/feePayment.ts"];

it("the payment-unavailable texts name the club's desk, never the website or a later update", () => {
  for (const t of [ONLINE_PAYMENT_UNAVAILABLE, ONLINE_PAYMENT_UNAVAILABLE_LABEL]) expect(t).not.toMatch(/website|next update|in the app right now/i);
  expect(ONLINE_PAYMENT_UNAVAILABLE).toMatch(/club's desk/);
  expect(SHARED.payments_not_configured).toMatch(/club's desk/);
});
it.each(PLAYER_PAYMENT_FILES)("%s: no visible text sends the player to the website for a payment", (f) => {
  const visible = src(f).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");   // comments are not shown
  expect(visible).not.toMatch(/(Reserve|Finish|Pay)[^"`]*on the website/i);
  expect(visible).not.toMatch(/Open \$\{APP_NAME\} on the website/);
  expect(visible).not.toMatch(/arrives in the next update\. Reserve/);
});
it("a fee club with online payment off: the button says so and stays disabled", () => {
  expect(reserveButton({ phase: "idle", signedIn: true, online: true, blocked: false, modePending: false, atDesk: false, priceKnown: true, feeOnline: false }))
    .toEqual({ label: ONLINE_PAYMENT_UNAVAILABLE_LABEL, disabled: true });
});
