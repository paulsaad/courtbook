import { addDays } from "./format";

/**
 * D-M1 (Paul, 11 Dec; Main #435): a manager reads money for the club's LAST 93 CLUB DAYS, today included
 * (today − 92 … today), the server setting club090.manager_money_days. The owner reads any range (the server limits a
 * single request). The phone asks only for the chosen days INTERSECTED with that window, never other days under the
 * chosen label; an empty intersection asks nothing. The server still decides: a refusal is shown as a refusal.
 */
export const MANAGER_MONEY_DAYS = 93;
export function moneyWindow(rank: string, from: string, to: string, today: string): { from: string; to: string; any: boolean } {
  if (rank === "owner") return { from, to, any: from <= to };
  const earliest = addDays(today, -(MANAGER_MONEY_DAYS - 1));
  const f = from > earliest ? from : earliest;
  const t = to < today ? to : today;
  return { from: f, to: t, any: f <= t };
}
