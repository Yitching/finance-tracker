import { useMemo, useState } from "react";
import { categoryChip, categoryColour } from "../lib/categoryStyle";
import { dayLabel, money, moneyWhole, shareText, startOfDay } from "../lib/money";
import type { Period } from "../lib/period";
import { CATEGORY_EMOJI, type Expense } from "../lib/types";
import { CategoryRing, ShareRing } from "./CategoryRing";

const CARDS = 6;
const TOP = 3;
const DAY = 86_400_000;

/** More than last time reads as a warning, less as good news: in words and an arrow, not colour alone. */
function Change({ now, before }: { now: number; before: number }) {
  const diff = now - before;
  const [text, tone] = !before
    ? ["New", "text-ink-soft"]
    : Math.abs(diff) < 1
      ? ["No change", "text-ink-soft"]
      : diff > 0
        ? [`▲ ${moneyWhole(diff)} more`, "text-danger"]
        : [`▼ ${moneyWhole(-diff)} less`, "text-good"];
  return <span className={`block max-w-full truncate text-xs font-semibold tabular-nums ${tone}`}>{text}</span>;
}

/**
 * Spending for one period (a calendar month or a billing cycle), by category, and compared
 * with the period before. `expenses` must cover both periods.
 */
export function PeriodSummary({
  period,
  previous,
  previousTitle,
  expenses,
  filtered,
  onSeeAll,
}: {
  period: Period;
  previous: Period;
  previousTitle: string;
  expenses: Expense[];
  /** A search is on, so this isn't everything. */
  filtered: boolean;
  /** Show one category's expenses as a list. */
  onSeeAll: (category: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const { total, categories, compareTotal, ongoing, days } = useMemo(() => {
    const now = Date.now();
    const from = period.from.getTime();
    const to = period.to.getTime();
    const ongoing = now >= from && now < to;
    // While a period is still running, compare against the same point of the last one.
    const prevFrom = previous.from.getTime();
    const prevTo = ongoing ? Math.min(previous.to.getTime(), prevFrom + (now - from)) : previous.to.getTime();

    let total = 0;
    let compareTotal = 0;
    const byName = new Map<string, { amount: number; before: number; rows: Expense[] }>();
    const entry = (name: string) => {
      if (!byName.has(name)) byName.set(name, { amount: 0, before: 0, rows: [] });
      return byName.get(name)!;
    };
    for (const e of expenses) {
      const t = new Date(e.spent_at).getTime();
      if (t >= from && t < to) {
        total += e.amount;
        const c = entry(e.category);
        c.amount += e.amount;
        c.rows.push(e);
      } else if (t >= prevFrom && t < prevTo) {
        compareTotal += e.amount;
        entry(e.category).before += e.amount;
      }
    }
    const categories = [...byName.entries()]
      .filter(([, c]) => c.rows.length > 0)
      .map(([name, c]) => ({ name, ...c, share: total > 0 ? c.amount / total : 0 }))
      .sort((a, b) => b.amount - a.amount);
    const length = Math.round((to - from) / DAY);
    const days = { total: length, done: ongoing ? Math.round((startOfDay(new Date(now)).getTime() - from) / DAY) + 1 : length };
    return { total, categories, compareTotal, ongoing, days };
  }, [expenses, period, previous]);

  if (!categories.length) {
    return <p className="rounded-3xl bg-card px-4 py-6 text-center text-ink-soft">{filtered ? "No matches in this period." : "Nothing logged in this period."}</p>;
  }

  // A search can take away the one you picked.
  const chosen = categories.find((c) => c.name === picked) ?? null;
  const count = categories.reduce((n, c) => n + c.rows.length, 0);
  const all = showAll || categories.indexOf(chosen!) >= CARDS;
  const shown = all ? categories : categories.slice(0, CARDS);
  const comparing = compareTotal > 0;

  return (
    <section aria-label="Where it went" className="animate-fade-up space-y-3">
      <div className="rounded-3xl bg-card px-3 py-4">
        <CategoryRing
          slices={categories.filter((c) => c.amount > 0).map((c) => ({ category: c.name, share: c.share }))}
          selected={chosen?.name ?? null}
          onSelect={setPicked}
          days={days}
        >
          {chosen && <span className="text-2xl leading-none">{CATEGORY_EMOJI[chosen.name] ?? "📦"}</span>}
          <b className={`font-display leading-tight font-extrabold tabular-nums ${(chosen?.amount ?? total) >= 10_000 ? "text-xl" : "text-[1.65rem]"}`}>
            {money(chosen ? chosen.amount : total)}
          </b>
          <span className="line-clamp-2 max-w-full text-xs text-ink-soft">
            {chosen
              ? `${shareText(chosen.share)} · ${chosen.name}`
              : filtered
                ? `${count} match${count === 1 ? "" : "es"}`
                : ongoing
                  ? `Day ${days.done} of ${days.total}`
                  : `${days.total} days`}
          </span>
          {comparing && <Change now={chosen ? chosen.amount : total} before={chosen ? chosen.before : compareTotal} />}
        </CategoryRing>
      </div>

      {chosen && (
        <div className="rounded-3xl bg-card px-4 pt-2 pb-1">
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 font-bold break-words">{chosen.rows.length > TOP ? `Biggest in ${chosen.name}` : chosen.name}</h3>
            <button onClick={() => onSeeAll(chosen.name)} className="min-h-11 shrink-0 text-sm font-bold text-accent">
              {chosen.rows.length > TOP ? `See all ${chosen.rows.length}` : "See in list"}
            </button>
          </div>
          <ul className="divide-y divide-line border-t border-line text-sm">
            {[...chosen.rows]
              .sort((a, b) => b.amount - a.amount)
              .slice(0, TOP)
              .map((e) => (
                <li key={e.id} className="flex gap-3 py-2.5">
                  <span className="min-w-0 flex-1 break-words">
                    {e.item}
                    <span className="text-ink-soft"> · {dayLabel(e.spent_at)}</span>
                  </span>
                  <b className="tabular-nums">{money(e.amount)}</b>
                </li>
              ))}
          </ul>
        </div>
      )}

      {comparing && (
        <p className="px-1 text-xs text-ink-soft">
          Compared with {ongoing ? "the same point of " : ""}
          {previousTitle}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        {shown.map((c) => (
          <button
            key={c.name}
            aria-pressed={chosen?.name === c.name}
            onClick={() => setPicked(chosen?.name === c.name ? null : c.name)}
            className="flex min-w-0 flex-col justify-between gap-2 rounded-3xl bg-card p-3 text-left transition active:scale-[0.98]"
            style={chosen?.name === c.name ? { boxShadow: `inset 0 0 0 2px ${categoryColour(c.name)}` } : undefined}
          >
            <span className="flex max-w-full items-center gap-2.5">
              <span className={`grid size-8 shrink-0 place-items-center rounded-xl text-base ${categoryChip(c.name)}`}>{CATEGORY_EMOJI[c.name] ?? "📦"}</span>
              <span className="min-w-0">
                <b className="block text-sm leading-tight break-words">{c.name}</b>
                <span className="block text-xs text-ink-soft">
                  {c.rows.length} expense{c.rows.length === 1 ? "" : "s"}
                </span>
              </span>
            </span>
            <span className="flex w-full items-center justify-between gap-0.5">
              <span className="min-w-0">
                <b className="block truncate tabular-nums">{c.amount >= 10_000 ? moneyWhole(c.amount) : money(c.amount)}</b>
                {comparing && <Change now={c.amount} before={c.before} />}
              </span>
              <ShareRing category={c.name} share={c.share} />
            </span>
          </button>
        ))}
      </div>
      {!all && categories.length > CARDS && (
        <button onClick={() => setShowAll(true)} className="min-h-11 w-full text-sm font-bold text-accent">
          Show {categories.length - CARDS} more
        </button>
      )}
    </section>
  );
}
