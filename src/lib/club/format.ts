/** Display helpers shared by server pages and client components (no server imports). */
export function money(cents: number | null | undefined): string {
  if (cents == null) return "-";
  const neg = cents < 0, v = Math.abs(cents);
  return `${neg ? "−" : ""}$${Math.floor(v / 100).toLocaleString("en-US")}.${String(v % 100).padStart(2, "0")}`;
}
export function pct(ratio: number | string | null | undefined): string {
  if (ratio == null || ratio === "") return "-";
  return `${Math.round(Number(ratio) * 100)}%`;
}
export function hours(min: number | string | null | undefined): string {
  if (min == null) return "-";
  const m = Math.round(Number(min));
  return m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60}`;
}
