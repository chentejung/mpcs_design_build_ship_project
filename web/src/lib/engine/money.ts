// Money arithmetic: amounts are kept to the cent; comparisons are exact to the cent.

export const round2 = (n: number) => {
  const r = Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100;
  return r === 0 ? 0 : r; // never -0
};

export const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));

/** Equal to the cent. */
export const sameCents = (a: number, b: number) => round2(a - b) === 0;

/** Rounds half away from zero to the presentation unit (1 or 1000). */
export function roundToUnit(n: number, unit: number) {
  const r = Math.sign(n) * Math.round(Math.abs(round2(n)) / unit) * unit;
  return r === 0 ? 0 : r;
}

export function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
}

/** "YYYY-MM" for every month from periodStart to yearEnd inclusive. */
export function monthsOf(periodStart: string, yearEnd: string) {
  const out: string[] = [];
  let [y, m] = periodStart.split("-").map(Number);
  const [ey, em] = yearEnd.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
