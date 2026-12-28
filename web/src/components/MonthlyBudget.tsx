import { useEffect, useMemo, useRef, useState } from "react";
import { money, moneyWhole } from "../lib/money";
import { periodRange, periodTitle, shiftPeriod, type Period, type PeriodEnds, type PeriodKey } from "../lib/period";
import { amountIn, applyPotChange, BUDGET_ID, potsFor, type Pot, type PotChange, type PotInPeriod } from "../lib/pots";
import { monthsBetween } from "../lib/recovery";
import { categoryBar, categoryChip } from "../lib/categoryStyle";

const BACK = 12;
const AHEAD = 12;

/** "$1,200", or "$1,200.50" when there are cents. */
const amt = (n: number) => (Number.isInteger(n) ? moneyWhole(n) : money(n));

type Edit = { id: string; label: string; base: number; value: string; scope: "only" | "onwards" };

/**
 * The budget, month by month: the total and every pot, each changeable for one month or from a
 * month onwards. Past months are read-only, so their history stays true.
 */
export function MonthlyBudget({
  pots,
  changes,
  onChanges,
  current,
  startAt,
  statementDay,
  periodEnds,
  spendNow,
  spendIn,
  base,
  payingBack,
  onEditPots,
}: {
  pots: Pot[];
  changes: PotChange[];
  /** `said` describes the change, e.g. "January 2027's budget is $1,500". */
  onChanges: (next: PotChange[], said: string) => void;
  /** The period you're in now. */
  current: Period;
  /** The month to open on; the current one if absent. */
  startAt: PeriodKey | null;
  statementDay: number | null;
  periodEnds: PeriodEnds;
  /** Spending by category in the current period. */
  spendNow: Record<string, number>;
  /** The same for a past period. */
  spendIn: (p: Period) => Promise<Record<string, number>>;
  /** The budget before any month's changes. */
  base: number;
  /** What recovery plans take off a period's budget. */
  payingBack: (key: PeriodKey) => number;
  /** Add, rename or remove pots (Settings). */
  onEditPots: () => void;
}) {
  const [offset, setOffset] = useState(() =>
    startAt ? Math.max(-BACK, Math.min(AHEAD, monthsBetween(current.key, startAt))) : 0,
  );
  const months = useMemo(
    () =>
      Array.from({ length: BACK + AHEAD + 1 }, (_, i) =>
        i === BACK ? current : shiftPeriod(current.key, i - BACK, statementDay, periodEnds),
      ),
    [current, statementDay, periodEnds],
  );
  const period = months[offset + BACK];
  const [spend, setSpend] = useState<Record<PeriodKey, Record<string, number>>>({});
  const [failed, setFailed] = useState<PeriodKey[]>([]);
  const [editing, setEditing] = useState<Edit | null>(null);
  const past = offset < 0;
  const future = offset > 0;
  const title = periodTitle(period, statementDay);
  /** "January", or "Jan bill". */
  const nameOf = (p: Period) => (statementDay ? periodTitle(p, statementDay) : periodTitle(p, null).split(" ")[0]);
  const name = nameOf(period);

  useEffect(() => {
    if (!past || spend[period.key] || failed.includes(period.key)) return;
    let alive = true;
    spendIn(period).then(
      (s) => alive && setSpend((all) => ({ ...all, [period.key]: s })),
      () => alive && setFailed((f) => [...f, period.key]),
    );
    return () => {
      alive = false;
    };
  }, [period, past, spend, failed, spendIn]);

  // Keep the chosen month in the middle of the strip.
  const strip = useRef<HTMLDivElement>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    const box = strip.current;
    const chip = chosen.current;
    if (!box || !chip) return;
    const still = !settled.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.clientWidth) / 2, behavior: still ? "auto" : "smooth" });
    settled.current = true;
  }, [offset]);

  const budgetIn = (key: PeriodKey) => {
    const set = amountIn(BUDGET_ID, base, key, changes);
    const off = payingBack(key);
    return { ...set, off, final: Math.max(0, Math.round((set.amount - off) * 100) / 100) };
  };
  const budget = budgetIn(period.key);
  const inPeriod = potsFor(pots, period.key, changes);
  const inPots = inPeriod.filter((p) => p.kind === "spend").reduce((sum, p) => sum + p.amount, 0);
  const outside = Math.round((budget.final - inPots) * 100) / 100;
  const spentBy = future ? null : past ? (spend[period.key] ?? null) : spendNow;
  const spent = spentBy ? Object.values(spentBy).reduce((sum, n) => sum + n, 0) : null;
  const left = spent === null ? 0 : budget.final - spent;
  const justHere = changes.filter((c) => c.period === period.key && c.scope === "only");

  const edit = (id: string, label: string, was: number) =>
    setEditing({ id, label, base: was, value: String(amountIn(id, was, period.key, changes).amount), scope: "only" });

  const value = Number(editing?.value);
  const valid = !!editing && editing.value.trim() !== "" && Number.isFinite(value) && value > 0;
  function save() {
    if (!editing || !valid) return;
    const amount = Math.round(value * 100) / 100;
    onChanges(
      applyPotChange(changes, { pot: editing.id, period: period.key, amount, scope: editing.scope }),
      `${editing.label} is ${amt(amount)} ${editing.scope === "only" ? `for ${name} only` : `from ${name} on`}`,
    );
    setEditing(null);
  }
  const next = shiftPeriod(period.key, 1, statementDay, periodEnds);
  const laterPlans = editing ? changes.some((c) => c.pot === editing.id && c.period > period.key) : false;
  const hereNow = editing ? changes.find((c) => c.pot === editing.id && c.period === period.key) : undefined;

  return (
    <div className="space-y-4">
      {/* Every month at a glance: what it's set to, and a dot where something is just for that month. */}
      <div ref={strip} className="no-scrollbar relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1" role="group" aria-label="Choose a month">
        {months.map((m, i) => {
          const on = i - BACK === offset;
          const b = budgetIn(m.key);
          const special = changes.some((c) => c.period === m.key && c.scope === "only");
          const [year, month] = m.key.split("-");
          const short = new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en-SG", { month: "short" });
          return (
            <button
              key={m.key}
              ref={on ? chosen : undefined}
              onClick={() => {
                setOffset(i - BACK);
                setEditing(null);
              }}
              aria-pressed={on}
              aria-label={`${periodTitle(m, statementDay)}, ${amt(b.final)}${special ? ", has amounts just for this month" : ""}`}
              className={`relative shrink-0 rounded-2xl px-3.5 py-2 text-center transition active:scale-95 ${
                on ? "bg-ink text-bg" : i < BACK ? "bg-card text-ink-soft" : "bg-card text-ink"
              }`}
            >
              <span className="block text-sm font-bold whitespace-nowrap">
                {i === BACK ? "Now" : year === current.key.slice(0, 4) ? short : `${short} ’${year.slice(2)}`}
              </span>
              <span className="block text-xs tabular-nums">{moneyWhole(b.final)}</span>
              {special && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent" aria-hidden />}
            </button>
          );
        })}
      </div>

      <section className="rounded-3xl bg-card p-4" aria-label={`Budget for ${title}`}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-bold">{title}</h2>
            <p className="text-xs text-ink-soft">
              {periodRange(period)} · {past ? "finished" : future ? "coming up" : "now"}
            </p>
          </div>
          {!past && (
            <button
              onClick={() => edit(BUDGET_ID, "Your budget", base)}
              className="shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-bold text-on-accent transition active:scale-95"
            >
              Change
            </button>
          )}
        </div>
        <div className="mt-3 font-display text-4xl font-extrabold tracking-tight tabular-nums">{amt(budget.final)}</div>
        <p className="mt-0.5 text-sm text-ink-soft">
          {budget.only ? (
            <>
              <span className="mr-1.5 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-ink">{name} only</span>
              usually {amt(budget.usual)}
            </>
          ) : (
            "Total budget, trips not included"
          )}
        </p>
        {budget.off > 0 && (
          <p className="mt-1 text-sm text-ink-soft">
            {amt(budget.amount)} less {money(budget.off)} for your recovery plan.
          </p>
        )}
        {spent !== null && (
          <>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-bg ring-1 ring-line/50" aria-hidden>
              <div
                className={`h-full rounded-full ${left < 0 ? "bg-danger" : "bg-accent"}`}
                style={{ width: `${budget.final > 0 ? Math.min(1, spent / budget.final) * 100 : 100}%` }}
              />
            </div>
            <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-sm text-ink-soft tabular-nums">
              <span>{money(spent)} spent</span>
              <span className={left < 0 ? "font-bold text-danger" : ""}>{left < 0 ? `${money(-left)} over` : `${money(left)} left`}</span>
            </p>
          </>
        )}
        {past && spent === null && (
          <p className="mt-2 text-sm text-ink-soft">
            {failed.includes(period.key) ? (
              <>
                Couldn't load what you spent.{" "}
                <button onClick={() => setFailed((f) => f.filter((k) => k !== period.key))} className="font-bold text-accent">
                  Try again
                </button>
              </>
            ) : (
              "Loading what you spent…"
            )}
          </p>
        )}
      </section>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h2 className="text-sm font-bold text-ink-soft">Pots in {name}</h2>
          {inPots > 0 && (
            <span className={`text-right text-sm tabular-nums ${outside < 0 ? "font-bold text-danger" : "text-ink-soft"}`}>
              {outside < 0
                ? `${amt(-outside)} more than the budget`
                : outside === 0
                  ? "Uses the whole budget"
                  : `${amt(outside)} not in a pot`}
            </span>
          )}
        </div>
        {inPeriod.length > 0 ? (
          <PotRows
            pots={inPeriod}
            spent={spentBy}
            unknown={past && spentBy === null}
            monthLabel={name}
            onTap={past ? undefined : (p) => edit(p.id, p.name, pots.find((b) => b.id === p.id)?.amount ?? p.amount)}
          />
        ) : (
          <p className="rounded-3xl bg-card px-4 py-4 text-sm text-ink-soft">No pots yet. They split the budget by category.</p>
        )}
        <p className="px-1 text-center text-sm text-ink-soft">
          {past ? "Finished months can't be changed." : inPots > 0 ? "Tap a spending pot to change it." : ""}{" "}
          <button onClick={onEditPots} className="font-bold text-accent">
            {inPeriod.length ? "Add or rename pots" : "Add a pot"}
          </button>
        </p>
      </div>

      {!past && justHere.length > 0 && (
        <button
          onClick={() =>
            onChanges(
              changes.filter((c) => !justHere.includes(c)),
              `${name} is back to your usual amounts`,
            )
          }
          className="w-full rounded-2xl px-4 py-3 text-sm font-bold text-ink ring-1 ring-line transition active:scale-[0.98]"
        >
          Put {name} back to usual amounts
        </button>
      )}

      {editing && (
        <div className="fixed inset-0 z-30 flex items-end bg-black/40" onClick={() => setEditing(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="animate-fade-up mx-auto w-full max-w-lg space-y-3 rounded-t-3xl bg-card p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Change ${editing.label}`}
          >
            <h2 className="font-bold break-words">
              {editing.label} · {title}
            </h2>
            <label className="flex items-center gap-1.5 rounded-2xl bg-bg px-4 py-3 text-2xl font-extrabold">
              $
              <input
                value={editing.value}
                onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                inputMode="decimal"
                aria-label="Amount"
                className="w-full bg-transparent tabular-nums outline-none"
                autoFocus
              />
            </label>
            {editing.id === BUDGET_ID && budget.off > 0 && (
              <p className="text-sm text-ink-soft">Your recovery plan then takes {money(budget.off)} off this.</p>
            )}
            <div className="grid gap-2" role="radiogroup" aria-label="Which months">
              {(
                [
                  ["only", `Just ${name}`, `${nameOf(next)} stays at ${amt(amountIn(editing.id, editing.base, next.key, changes).amount)}`],
                  [
                    "onwards",
                    `${name} and every month after`,
                    laterPlans ? "Replaces what you've set for later months" : "Your new usual amount. Earlier months keep theirs",
                  ],
                ] as const
              ).map(([scope, label, hint]) => (
                <button
                  key={scope}
                  type="button"
                  role="radio"
                  aria-checked={editing.scope === scope}
                  onClick={() => setEditing({ ...editing, scope })}
                  className={`rounded-2xl px-4 py-2.5 text-left ring-1 ${editing.scope === scope ? "ring-2 ring-accent" : "ring-line"}`}
                >
                  <span className="block text-sm font-bold">{label}</span>
                  <span className="block text-xs text-ink-soft">{hint}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hereNow && (
                <button
                  type="button"
                  onClick={() => {
                    onChanges(
                      changes.filter((c) => c !== hereNow),
                      `${name}'s change is undone`,
                    );
                    setEditing(null);
                  }}
                  className="py-2 text-sm font-medium text-danger"
                >
                  Undo {name}'s change
                </button>
              )}
              <span className="flex-1" />
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl px-3 py-2 text-sm font-medium text-ink-soft">
                Cancel
              </button>
              <button disabled={!valid} className="rounded-xl bg-accent px-5 py-2 text-sm font-bold text-on-accent disabled:opacity-40">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/** Pots for one month: amount, a one-month tag, and (when known) what was spent. */
export function PotRows({
  pots,
  spent,
  unknown = false,
  monthLabel,
  onTap,
}: {
  pots: PotInPeriod[];
  /** Spending by category in that month; null to leave spend out (a month still to come). */
  spent: Record<string, number> | null;
  /** The month has spending, but it isn't loaded. */
  unknown?: boolean;
  monthLabel: string;
  onTap?: (pot: PotInPeriod) => void;
}) {
  return (
    <ul className="divide-y divide-line rounded-3xl bg-card px-4">
      {pots.map((p) => {
        const save = p.kind === "save";
        const used = save ? p.saved : (spent?.[p.category ?? ""] ?? 0);
        const over = !save && spent !== null && used > p.amount;
        const tappable = !!onTap && !save;
        const body = (
          <>
            <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-lg ${save ? "bg-bg" : categoryChip(p.category ?? "")}`}>
              {p.emoji}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold break-words">{p.name}</span>
              <span className="block text-xs text-ink-soft">
                {p.only && (
                  <span className="mr-1 rounded-full bg-accent/15 px-1.5 py-px text-[10px] font-bold text-ink">{monthLabel} only</span>
                )}
                {save
                  ? `${money(p.saved)} saved · carries over`
                  : p.only
                    ? `usually ${moneyWhole(p.usual)}`
                    : spent === null
                      ? (unknown ? "Spending not loaded" : "Planned")
                      : `Spent ${money(used)}`}
              </span>
              {(save || spent !== null) && (
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-bg">
                  <span
                    className={`block h-full rounded-full ${over ? "bg-pink-500" : save ? "bg-lime-400" : categoryBar(p.category ?? "")}`}
                    style={{ width: `${Math.min(1, used / p.amount) * 100}%` }}
                  />
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className={`block font-bold tabular-nums ${over ? "text-danger" : ""}`}>{moneyWhole(p.amount)}</span>
              <span className={`block text-[11px] tabular-nums ${over ? "text-danger" : "text-ink-faint"}`}>
                {save ? "target" : spent === null ? (unknown ? "budget" : "planned") : over ? `over ${money(used - p.amount)}` : `${money(p.amount - used)} left`}
              </span>
            </span>
          </>
        );
        return (
          <li key={p.id}>
            {tappable ? (
              <button onClick={() => onTap!(p)} className="flex w-full items-center gap-3 py-3 text-left transition active:opacity-70">
                {body}
              </button>
            ) : (
              <div className="flex items-center gap-3 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
