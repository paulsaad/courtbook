# Native payments: state model, transitions, harness, pay at the club (7 Dec 2026, Aux)

Online fee payment (M12.4) is **off in every distributed build** (`EXPO_PUBLIC_FEE_PAYMENTS` unset). No real payment processing is connected. Everything below is local.

## 1. States: the brief's model mapped onto what exists

The app shows only what the server says (`/api/native/pay/status`, `src/lib/payments/startFlow.ts feePaymentStatus`). A return from the payment page or a deep link is never proof (`payment-return.tsx`; docs/m12 §76).

| Brief | Server `state` / record | App screen (`lib/feePayment.ts payView`) | Primary action |
|---|---|---|---|
| Not started | `awaiting_payment`, no attempt | "Pay the booking fee to confirm" | Pay |
| Initiating | request in flight (`PayController.busy`) | the button is busy; a second tap is ignored | — |
| Awaiting user action | `payment_open` | "Payment in progress" | Continue payment (the **same** page) |
| Processing | `checking` (outcome unknown) | "Checking your payment … Don't pay again" | Check payment |
| Confirmed | `confirmed` | "Court booked" | See booking |
| Failed | attempt `failed` → `awaiting_payment` (tries left) | "That payment didn't go through. Nothing was charged." | Pay (a new attempt) |
| Cancelled | provider page cancelled → attempt `expired` | "That payment page expired. If you were charged, the fee will be refunded." | Pay |
| Expired | `hold_expired` | "Hold ended", with the no-fee or uncertain sentence from the server's `noFeeTaken` | none |
| Refund pending | `refund_due` / payment `refund_due` | "Booking not confirmed, refund due" | none |
| Refunded | payment `refunded` | booking page: "$x refunded · Refunded" (`feeLine`) | none |
| Unknown or unavailable | 503 `payment_status_unavailable`, a lost answer, a state the app does not know | no state is guessed; "Check payment" is offered; the request key is kept | Check payment |

## 2. Transitions and their guards

| From | Event | To | Guard (where) |
|---|---|---|---|
| any | tap Pay | Initiating | online; the request key is **saved before sending**; refused if it can't be saved (`start`) |
| Initiating | page URL | Awaiting user action | https only (`safePaymentPage`); key kept |
| Initiating | answer lost | Unknown | key kept; **nothing re-sent automatically**; "Tap Check payment" |
| Initiating | `payment_uncertain` / `payment_in_progress` | Processing | key kept; Pay not offered |
| Initiating | final refusal (`hold_expired`, `not_payable`, `attempts_exhausted`) | Expired / ended | key dropped |
| Awaiting user action | the player returns, closes the page or the app is killed | Awaiting user action | the entry survives a restart (secure storage, per account); `toRecover` reopens it |
| Processing | Check | Confirmed / Failed / Refund pending | status read only, never a start |
| any | account switch | — | nothing is sent for the other account (`authFor`); the entry stays for its owner |
| any | offline | — | nothing is sent |

**Invariant:** while an attempt is unresolved (`payment_open`, `checking`, or a kept key), the app never offers a fresh Pay. The same key always names the same attempt. Release of the hold is not offered while money may still arrive (`canAbandon` false outside `awaiting_payment`).

## 3. Harness and evidence

| Level | Status |
|---|---|
| Unit | `feePayment.test.ts` (60), `paymentStatus`, `bookingPayLine`, `bookingFeeOnlineCancelled` |
| Component | `payScreen.test.tsx`, `payAccountBinding.test.tsx` |
| **Mock integration (new)** | `mobile/e2e/payments`: 18 tests over 24 scenarios. The real `PayController` runs over HTTP against a contract stand-in that copies the website's state precedence rule for rule. **Planted fault** (a new key on every tap) is caught by 4 tests |
| Local database | **blocked:** needs Main's local payment simulator and the website routes running on the local stack |
| Staging, device | not authorized or not available |

**Scenarios covered** (numbers from the brief):
- success;
- declined;
- user cancels;
- page abandoned or closed;
- provider answer lost;
- app answer lost;
- duplicate taps;
- app killed, then restarted and recovered;
- completion while the app was closed;
- delayed confirmation;
- hold expiry;
- payment after expiry (refund due);
- slot taken;
- refund pending, completed and failed (the screen stays "refund due");
- account switch;
- offline;
- status unavailable;
- provider down;
- someone else's payment.

## 4. Pay at the club (C10): review and proposal

**Already true in 0.8.0:**
- The panel says "Reserve: you pay at the club".
- The booking reads "Payment: $30 at the club · Nothing was charged in the app".
- The court price is never shown as "$0" ("Set by the club" when unknown).
- Cancellation shows the club's cutoff: "free cancellation until Fri 14:00".
- A desk booking is never shown as paid.
- The money line comes from the booking's own payment record, never from the club's current mode, so a club that switched modes does not rewrite old bookings.

**Missing, and why:**
- **Paid / unpaid at the desk.** The app cannot know this. Main's reception-money design (RM0–RM10, #287) is not built. Prototype: `lib/deskPayment.ts`, **off by default** (`DESK_STATUS_AVAILABLE = false`), and not wired into any screen. It shows "paid at the club" only from the club's own record, and never turns an unknown into paid. Tests are in `deskPayment.test.ts`.
- **Clubs offering both modes:** not supported by the server today (one `payment_mode` per club). The proposal for when it is: the panel offers "Pay at the club" or "Pay the booking fee now" as two clear choices, with the default "Pay at the club" for the pilot. **Needs Paul's fee policy and Main's contract.**
- **Future online payment:** nothing in the customer wording promises it.

**No final fee policy is assumed.**
