// Figures as financial statements present them: thousands separators, negatives in brackets, a
// dash for nil. Amounts reaching these helpers are in currency units, already rounded to the
// presentation unit, so no decimals are shown.

const WHOLE = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/**
 * An amount in currency units shown in the presentation unit (thousands divide by 1,000):
 * 18000 → "18,000", -18000 → "(18,000)", 0 → "–" (nil), null or undefined → "—" (no figure).
 */
export function amount(n: number | null | undefined, unit: 1 | 1000 = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const v = Math.round(unit === 1000 ? n / 1000 : n);
  if (v === 0) return "–";
  const text = WHOLE.format(Math.abs(v));
  return v < 0 ? `(${text})` : text;
}

/** A percentage, e.g. 12.04 → "12.0%", -3.5 → "(3.5%)"; null → "n/a" (last year's figure was nil). */
export function percent(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "n/a";
  const text = `${Math.abs(n).toFixed(digits)}%`;
  return n < 0 ? `(${text})` : text;
}

/** A ratio's value in its unit: "12.3%", "45 days", "1.8×"; null → "—". */
export function ratioValue(r: { unit: "percent" | "days" | "times"; value: number | null | undefined }): string {
  const v = r.value;
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (r.unit === "percent") return `${v.toFixed(1)}%`;
  if (r.unit === "days") return `${Math.round(v)} days`;
  return `${v.toFixed(1)}×`;
}

/** An anchor id for a disclosure note key, e.g. "Trade and other receivables" → "note-trade-and-other-receivables". */
export const noteAnchor = (key: string) =>
  `note-${key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
