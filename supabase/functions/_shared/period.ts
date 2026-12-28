// Spending periods on the server: the same rules as web/src/lib/period.ts, in Singapore time.
// A billing cycle is named after the month its statement is issued in; null = calendar months.

export const DAY = 86_400_000;
// Singapore has no daylight saving, so a fixed offset gives local wall-clock time.
export const SGT = 8 * 3_600_000;

export type Period = { key: string; from: number; to: number };

export const sgt = (t: number) => {
  const d = new Date(t + SGT);
  return { year: d.getUTCFullYear(), month0: d.getUTCMonth(), day: d.getUTCDate(), hour: d.getUTCHours(), weekday: d.getUTCDay() };
};
export const midnight = (year: number, month0: number, day: number) => Date.UTC(year, month0, day) - SGT;
const daysIn = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
const keyOf = (year: number, month0: number) => {
  const d = new Date(Date.UTC(year, month0, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

function afterStatement(year: number, month0: number, statementDay: number) {
  const d = new Date(Date.UTC(year, month0, 1));
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  return midnight(y, m, Math.min(statementDay, daysIn(y, m)) + 1);
}

/** Periods ended early ("Statement's out"): period key → day the next one starts, "YYYY-MM-DD". */
export type PeriodEnds = Record<string, string>;
const dayStart = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return midnight(y, m - 1, d);
};

function basePeriod(year: number, month0: number, statementDay: number | null): Period {
  const key = keyOf(year, month0);
  if (!statementDay) return { key, from: midnight(year, month0, 1), to: midnight(year, month0 + 1, 1) };
  return { key, from: afterStatement(year, month0 - 1, statementDay), to: afterStatement(year, month0, statementDay) };
}

export function periodFor(year: number, month0: number, statementDay: number | null, ends: PeriodEnds): Period {
  const base = basePeriod(year, month0, statementDay);
  const prevKey = keyOf(year, month0 - 1);
  const startEarly = ends[prevKey] ? dayStart(ends[prevKey]) : null;
  const from = startEarly !== null && startEarly < base.to ? startEarly : base.from;
  const endEarly = ends[base.key] ? dayStart(ends[base.key]) : null;
  return { key: base.key, from, to: endEarly !== null && endEarly > from ? endEarly : base.to };
}

export function currentAndPrevious(statementDay: number | null, now: number, ends: PeriodEnds = {}) {
  const { year, month0 } = sgt(now);
  // Early ends move boundaries by days, so a step or two always lands in the right one.
  let offset = 0;
  for (let i = 0; i < 3 && now < periodFor(year, month0 + offset, statementDay, ends).from; i++) offset--;
  for (let i = 0; i < 3 && now >= periodFor(year, month0 + offset, statementDay, ends).to; i++) offset++;
  return {
    current: periodFor(year, month0 + offset, statementDay, ends),
    previous: periodFor(year, month0 + offset - 1, statementDay, ends),
  };
}

/** The saved early ends, ignoring anything malformed. */
export function readEnds(saved: unknown): PeriodEnds {
  const ends: PeriodEnds = {};
  for (const [k, v] of Object.entries((saved ?? {}) as Record<string, unknown>)) {
    if (/^\d{4}-\d{2}$/.test(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) ends[k] = v;
  }
  return ends;
}

/** "YYYY-MM-DD" in Singapore time. */
export const sgtDate = (t: number) => new Date(t + SGT).toISOString().slice(0, 10);

// "GRAB*A-6XYZ" and "Grab" should count as the same place.
export const placeOf = (r: { item: string; merchant: string | null }) =>
  (r.merchant?.split("*")[0] || r.item).toLowerCase().replace(/[^a-z]+/g, " ").trim();
