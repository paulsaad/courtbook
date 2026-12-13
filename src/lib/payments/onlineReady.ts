/** WS5 (device test 12 Dec): can a REAL (non-demo) club take money online on this deployment? Only through a real
 *  payment provider that is implemented and configured. Today there is none: 'simulated' collects nothing (the database
 *  refuses it for real clubs, payments_not_configured) and 'whish' refuses every start (whish.ts). So this is false
 *  everywhere, and the booking panels say online payment is not available instead of offering it. When a real provider
 *  is implemented, it is added to REAL_PROVIDERS in the same reviewed change (and paymentConfigProblem must pass).
 *  A demo club's simulated payment is not affected (it collects nothing and says so). No secret is read here. */
export const REAL_PROVIDERS: readonly string[] = [];

export function realOnlinePaymentReady(env: Record<string, string | undefined> = process.env): boolean {
  return REAL_PROVIDERS.includes((env.PAYMENT_PROVIDER ?? "").trim());
}

export function onlinePaymentOff(isDemo: boolean | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  return !isDemo && !realOnlinePaymentReady(env);
}
