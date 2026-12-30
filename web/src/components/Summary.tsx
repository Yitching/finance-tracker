import { useMemo } from "react";
import { money } from "../lib/money";
import type { Period } from "../lib/period";
import { CATEGORY_EMOJI, type Expense } from "../lib/types";
import { categoryBar, categoryChip } from "../lib/categoryStyle";

/**
 * Spending for one period (a calendar month or a billing cycle), with its categories
 * and a comparison against the period before. `expenses` must cover both periods.
 */
export function PeriodSummary({
  period,
  previous,
  previousTitle,
  expenses,
}: {
  period: Period;
  previous: Period;
  previousTitle: string;
  expenses: Expense[];
}) {
  const { total, byCategory, compareTotal, ongoing } = useMemo(() => {
    const now = Date.now();
    const from = period.from.getTime();
    const to = period.to.getTime();
    const ongoing = now >= from && now < to;
    // While a period is still running, compare against the same point of the last one.
    const prevFrom = previous.from.getTime();
    const prevTo = ongoing ? Math.min(previous.to.getTime(), prevFrom + (now - from)) : previous.to.getTime();

    let total = 0;
    let compareTotal = 0;
    const cats = new Map<string, number>();
    for (const e of expenses) {
      const t = new Date(e.spent_at).getTime();
      if (t >= from && t < to) {
        total += e.amount;
        cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount);
      } else if (t >= prevFrom && t < prevTo) {
        compareTotal += e.amount;
      }
    }
    return { total, byCategory: [...cats.entries()].sort((a, b) => b[1] - a[1]), compareTotal, ongoing };
  }, [expenses, period, previous]);

  const max = byCategory[0]?.[1] ?? 0;
  const diff = total - compareTotal;

  return (
    <section className="animate-fade-up rounded-3xl bg-card p-5 shadow-sm ring-1 ring-line">
      <h2 className="font-bold">Where it went</h2>
      {compareTotal > 0 && (
        <div className={`mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold ${diff > 0 ? "bg-red-100 text-red-700 dark:bg-red-400/20 dark:text-red-200" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200"}`}>
          {diff > 0 ? "▲" : "▼"} {money(Math.abs(diff))} vs {ongoing ? `same point of ${previousTitle}` : previousTitle}
        </div>
      )}

      {byCategory.length > 0 ? (
        <ul className="mt-5 space-y-3">
          {byCategory.map(([cat, amt]) => (
            <li key={cat} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-xl text-base ${categoryChip(cat)}`}>
                    {CATEGORY_EMOJI[cat] ?? "📦"}
                  </span>
                  {cat}
                </span>
                <span className="tabular-nums text-ink-soft">
                  {money(amt)} · {total ? Math.round((amt / total) * 100) : 0}%
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-bg">
                {/* scaleX, not width: animating width re-lays out the page every frame. */}
                <div
                  className={`h-full origin-left rounded-full ${categoryBar(cat)} transition-transform duration-500 ease-[var(--ease-out)]`}
                  style={{ transform: `scaleX(${max ? amt / max : 0})` }}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-ink-soft">Nothing logged in this period.</p>
      )}
    </section>
  );
}
