import type { ReactNode } from "react";
import { money, moneyWhole } from "../lib/money";
import { daysLeft, periodRange, periodTitle, type Period } from "../lib/period";
import type { SafeToSpend } from "../lib/safeToSpend";

const DAY = 86_400_000;

/**
 * The top of Spending: which period you're looking at (with arrows to move), what it came
 * to, and how that sits against the budget. Home has the big number; this stays compact, and
 * its daily figure is Home's (`safe`), so the two never disagree.
 */
export function BudgetCard({
  total,
  period,
  statementDay,
  budget,
  safe,
  loading,
  failed,
  onPrevious,
  onNext,
  onChangeBudget,
  children,
}: {
  total: number;
  period: Period;
  statementDay: number | null;
  /** Null until you've set one. */
  budget: number | null;
  /** Home's sums, for the period you're in now. */
  safe: SafeToSpend | null;
  loading: boolean;
  /** The period couldn't be loaded, so there is no total to show. */
  failed?: boolean;
  onPrevious: () => void;
  /** Null on the current period: there's nothing after it yet. */
  onNext: (() => void) | null;
  /** Open this month's budget to change it; absent on finished months. */
  onChangeBudget?: () => void;
  /** Anything that belongs with the period, e.g. "back to this month". */
  children?: ReactNode;
}) {
  const left = daysLeft(period);
  const remaining = (budget ?? 0) - total;
  const over = budget !== null && remaining < 0;
  const used = budget ? total / budget : 0;
  const days = Math.max(1, Math.round((period.to.getTime() - period.from.getTime()) / DAY));
  const elapsed = Math.min(days, Math.max(1, Math.ceil((Date.now() - period.from.getTime()) / DAY)));
  // While it's running, "on track" means heading for no more than the budget.
  const ahead = !!safe && budget !== null && (safe.budgetGone || (safe.projected ?? 0) > budget);
  const status = over
    ? { text: "Over budget", tone: "text-danger" }
    : left === null
      ? { text: "Within budget", tone: "text-good" }
      : ahead
        ? { text: "Faster than planned", tone: "text-amber-700 dark:text-amber-400" }
        : { text: "On track", tone: "text-good" };

  const arrow = "grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none ring-1 ring-line transition active:scale-95 disabled:opacity-30";

  return (
    <section className="animate-fade-up rounded-3xl bg-card p-4">
      <div className="flex items-center gap-2">
        <button onClick={onPrevious} aria-label="Previous period" className={arrow}>
          ‹
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h2 className="font-bold">{periodTitle(period, statementDay)}</h2>
          <p className="text-xs text-ink-soft">{periodRange(period)}</p>
        </div>
        <button onClick={() => onNext?.()} disabled={!onNext} aria-label="Next period" className={arrow}>
          ›
        </button>
      </div>
      {failed ? null : loading ? (
        <div className="mt-4 h-20 animate-pulse rounded-2xl bg-bg" />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-display text-3xl font-extrabold tracking-tight tabular-nums">{money(total)}</span>
            {budget !== null && <span className={`text-sm font-bold ${status.tone}`}>{status.text}</span>}
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-bg ring-1 ring-line/50" aria-hidden>
            <div
              className={`h-full origin-left rounded-full transition-transform duration-500 ease-[var(--ease-out)] ${over ? "bg-danger" : "bg-accent"}`}
              style={{ transform: `scaleX(${Math.min(1, used)})` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-sm text-ink-soft tabular-nums">
            <span>
              {budget === null ? "No budget yet" : `${Math.round(used * 100)}% of ${moneyWhole(budget)}`}
              {onChangeBudget && (
                <button onClick={onChangeBudget} className="ml-2 font-bold text-accent">
                  {budget === null ? "Set a budget" : "Change budget"}
                </button>
              )}
            </span>
            <span className={over ? "font-bold text-danger" : ""}>
              {budget === null ? null : over ? `${money(-remaining)} over` : `${money(remaining)} left`}
            </span>
          </div>
          {left !== null && left > 0 && (
            <p className="mt-0.5 text-sm text-ink-soft tabular-nums">
              {left} day{left === 1 ? "" : "s"} left
              {over
                ? `, ${money(total / elapsed)} a day so far`
                : !safe || budget === null
                  ? ""
                  : safe.budgetGone
                    ? ". What's left is held for bills"
                    : `. Today's share is ${money(safe.allowance)}`}
            </p>
          )}
        </>
      )}
      {children}
    </section>
  );
}
