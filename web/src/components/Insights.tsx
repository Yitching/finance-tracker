import { useMemo, type ReactNode } from "react";
import { useInsight } from "../lib/insight";
import { money, startOfDay } from "../lib/money";
import { periodRange } from "../lib/period";
import type { Expense } from "../lib/types";

function LocalAnalytics({ expenses }: { expenses: Expense[] }) {
  const { days, total, average } = useMemo(() => {
    const today = startOfDay();
    const days = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(today);
      day.setDate(today.getDate() - (13 - i));
      const next = new Date(day);
      next.setDate(day.getDate() + 1);
      const amount = expenses
        .filter((e) => {
          const t = new Date(e.spent_at);
          return t >= day && t < next;
        })
        .reduce((sum, e) => sum + e.amount, 0);
      return { label: day.toLocaleDateString("en-SG", { weekday: "short" }), amount };
    });
    const total = expenses.reduce((sum, e) => sum + e.amount, 0);
    const activeDays = new Set(expenses.map((e) => new Date(e.spent_at).toDateString())).size;
    return { days, total, average: activeDays ? total / activeDays : 0 };
  }, [expenses]);
  const max = Math.max(...days.map((d) => d.amount), 1);

  return (
    <>
      {/* `expenses` is the ledger's rolling window: about two months, not the current one. */}
      <section className="space-y-2">
        <h2 className="px-1 text-sm font-bold text-ink-soft">Last 2 months</h2>
        <dl className="grid grid-cols-2 gap-3 rounded-3xl bg-card p-4">
          <div className="min-w-0">
            <dt className="text-sm text-ink-soft">Total spent</dt>
            <dd className="text-xl font-extrabold tabular-nums">{money(total)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm text-ink-soft">Average spending day</dt>
            <dd className="text-xl font-extrabold tabular-nums">{money(average)}</dd>
          </div>
        </dl>
      </section>
      <section className="rounded-3xl bg-card p-5">
        <h2 className="font-bold">Last 14 days</h2>
        <div className="@container mt-5 flex h-36 items-end gap-1" aria-label="Spending over the last 14 days">
          {days.map((d, i) => (
            <div key={`${d.label}-${i}`} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1">
              <div
                className="rounded-t-lg bg-accent"
                style={{ height: `${Math.max(d.amount ? 8 : 2, (d.amount / max) * 112)}px` }}
                title={`${d.label}: ${money(d.amount)}`}
              />
              <span className="overflow-hidden text-center text-[11px] text-ink-faint">
                <span className="@max-[18rem]:hidden">{d.label.slice(0, 2)}</span>
                <span className="hidden @max-[18rem]:inline">{d.label.slice(0, 1)}</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/** `children` is the Bills radar, which App builds from a longer history. */
export function Insights({
  expenses,
  projected,
  children,
}: {
  expenses: Expense[];
  /** The same "On pace for" as Safe to spend. */
  projected: number | null;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-5">
      <InsightCard projected={projected} />
      {children}
      <LocalAnalytics expenses={expenses} />
    </div>
  );
}

// Spending more is red, spending less is green, and each says so in words too.
const TONE = {
  up: { mark: "▲ More", className: "text-danger" },
  down: { mark: "▼ Less", className: "text-good" },
  neutral: { mark: "•", className: "text-ink-faint" },
};

/** The AI headline. Loads on open; the server caches it until your data or the day changes. */
function InsightCard({ projected }: { projected: number | null }) {
  const { result, busy, error, load } = useInsight();
  const p = result?.period; const t = result?.totals;
  return <section className="animate-fade-up rounded-3xl bg-card p-5">
    <div className="flex items-center gap-2 text-xs text-ink-faint"><span className="flex-1">{p ? `${periodRange({ key: p.key, from: new Date(p.from), to: new Date(p.to) })}${p.ongoing ? ` · day ${p.daysElapsed} of ${p.daysTotal}` : ""}` : "This period"}</span><button onClick={() => void load(true)} disabled={busy} className="font-medium text-accent disabled:opacity-50">{busy ? "Thinking…" : "Refresh"}</button></div>
    {error && <p className="mt-3 rounded-xl bg-danger/10 p-3 text-sm text-danger">{error}</p>}
    {!result && busy && <div className="mt-3 space-y-2"><div className="h-6 w-4/5 animate-pulse rounded bg-bg" /><div className="h-4 w-3/5 animate-pulse rounded bg-bg" /></div>}
    {result && <div className={`mt-2 space-y-4 ${busy ? "opacity-60" : ""}`}>
      <div><p className="text-lg font-semibold leading-snug">{result.headline}</p>{result.detail && <p className="mt-1 text-sm text-ink-soft">{result.detail}</p>}</div>
      {t && t.thisPeriod > 0 && <div className="grid grid-cols-2 gap-3 text-sm"><div className="rounded-2xl bg-bg p-3"><div className="text-xs text-ink-faint">So far</div><div className="mt-0.5 font-bold tabular-nums">{money(t.thisPeriod)}</div><div className="text-xs text-ink-soft">{money(t.sameTimeLastPeriod)} same time last period</div></div>{p?.ongoing && projected !== null ? <div className="rounded-2xl bg-bg p-3"><div className="text-xs text-ink-faint">On pace for</div><div className="mt-0.5 font-bold tabular-nums">{money(projected)}</div><div className="text-xs text-ink-soft">{money(t.lastPeriodFull)} last period</div></div> : <div className="rounded-2xl bg-bg p-3"><div className="text-xs text-ink-faint">Last period</div><div className="mt-0.5 font-bold tabular-nums">{money(t.lastPeriodFull)}</div></div>}</div>}
      {(result.highlights ?? []).length > 0 && <ul className="space-y-2 text-sm">{(result.highlights ?? []).map((h) => { const tone = TONE[h.tone] ?? TONE.neutral; return <li key={h.text} className="flex gap-2"><span className={`shrink-0 font-bold ${tone.className}`}>{tone.mark}</span><span>{h.text}</span></li>; })}</ul>}
      {result.tip && <p className="rounded-2xl bg-amber-100 p-3 text-sm dark:bg-amber-400/20"><span className="font-semibold">Try: </span>{result.tip}</p>}
    </div>}
  </section>;
}
