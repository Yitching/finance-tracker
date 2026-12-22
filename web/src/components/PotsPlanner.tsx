import { useEffect, useMemo, useState } from "react";
import { money, moneyWhole } from "../lib/money";
import { periodTitle, shiftPeriod, type Period, type PeriodEnds } from "../lib/period";
import { applyPotChange, potsFor, removePotChange, type Pot, type PotChange, type PotInPeriod } from "../lib/pots";
import { categoryBar, categoryChip } from "../lib/categoryStyle";

const monthName = (p: Period, statementDay: number | null) => periodTitle(p, statementDay).split(" ")[0];

/**
 * Pots, month by month. Step through months to see each one's pot amounts and spending;
 * change a pot for just one month or from a month onwards. Past months are read-only, so
 * their history stays true; future months can be planned ahead.
 */
export function PotsPlanner({
  pots,
  changes,
  onChanges,
  current,
  statementDay,
  periodEnds,
  spendIn,
  budget,
  onEditPots,
}: {
  pots: Pot[];
  changes: PotChange[];
  onChanges: (next: PotChange[]) => void;
  /** The period you're in now. */
  current: Period;
  statementDay: number | null;
  periodEnds: PeriodEnds;
  /** Spending by category in a period. */
  spendIn: (p: Period) => Promise<Record<string, number>>;
  budget: number;
  /** Add, rename or remove pots (Settings). */
  onEditPots: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const period = useMemo(
    () => (offset === 0 ? current : shiftPeriod(current.key, offset, statementDay, periodEnds)),
    [offset, current, statementDay, periodEnds],
  );
  const [spend, setSpend] = useState<Record<string, Record<string, number>>>({});
  const [editing, setEditing] = useState<{ pot: PotInPeriod; value: string; scope: "only" | "onwards" } | null>(null);
  const past = offset < 0;
  const future = offset > 0;
  const name = monthName(period, statementDay);

  useEffect(() => {
    if (future || spend[period.key]) return;
    let alive = true;
    void spendIn(period).then((s) => alive && setSpend((all) => ({ ...all, [period.key]: s })));
    return () => {
      alive = false;
    };
  }, [period, future, spend, spendIn]);

  const inPeriod = potsFor(pots, period.key, changes);
  const total = inPeriod.filter((p) => p.kind === "spend").reduce((s, p) => s + p.amount, 0);
  const hasChangeHere = (pot: string) => changes.some((c) => c.pot === pot && c.period === period.key);

  function save() {
    if (!editing) return;
    const n = Number(editing.value);
    if (!Number.isFinite(n) || n <= 0) return;
    onChanges(applyPotChange(changes, { pot: editing.pot.id, period: period.key, amount: Math.round(n * 100) / 100, scope: editing.scope }));
    setEditing(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-3xl bg-card p-1.5">
        <button
          onClick={() => {
            setOffset((o) => o - 1);
            setEditing(null);
          }}
          disabled={offset <= -12}
          aria-label="Previous month"
          className="grid size-10 shrink-0 place-items-center rounded-xl text-2xl leading-none active:bg-bg disabled:opacity-25"
        >
          ‹
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="font-semibold">{periodTitle(period, statementDay)}</div>
          <div className="text-xs text-ink-soft">{past ? "Finished · read-only" : future ? "Coming up · plan ahead" : "This month"}</div>
        </div>
        <button
          onClick={() => {
            setOffset((o) => o + 1);
            setEditing(null);
          }}
          disabled={offset >= 3}
          aria-label="Next month"
          className="grid size-10 shrink-0 place-items-center rounded-xl text-2xl leading-none active:bg-bg disabled:opacity-25"
        >
          ›
        </button>
      </div>

      <p className="flex justify-between px-1 text-sm text-ink-soft">
        <span>Spending pots</span>
        <span>
          <b className="text-ink tabular-nums">{moneyWhole(total)}</b> of your {moneyWhole(budget)} budget
        </span>
      </p>

      <PotRows
        pots={inPeriod}
        spent={future ? null : (spend[period.key] ?? null)}
        monthLabel={name}
        onTap={past ? undefined : (p) => setEditing({ pot: p, value: String(p.amount), scope: "only" })}
      />

      <p className="px-1 text-center text-xs text-ink-faint">
        {past ? "Past months can't be changed, so their history stays true." : "Tap a spending pot to change its amount."}{" "}
        <button onClick={onEditPots} className="font-bold text-accent">
          Add or rename pots
        </button>
      </p>

      {editing && (
        <div className="fixed inset-0 z-30 flex items-end bg-black/40" onClick={() => setEditing(null)}>
          <div
            className="animate-fade-up mx-auto w-full max-w-lg space-y-3 rounded-t-3xl bg-card p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={`Change ${editing.pot.name}`}
          >
            <h2 className="font-bold">
              {editing.pot.emoji} {editing.pot.name} · {periodTitle(period, statementDay)}
            </h2>
            <label className="flex items-center gap-1.5 rounded-2xl bg-bg px-4 py-3 text-2xl font-extrabold">
              $
              <input
                value={editing.value}
                onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                inputMode="decimal"
                aria-label="Amount"
                className="w-full bg-transparent tabular-nums outline-none"
                autoFocus
              />
            </label>
            <div className="grid gap-2" role="radiogroup" aria-label="Which months">
              {(
                [
                  ["only", `Just ${name}`, `Back to ${moneyWhole(editing.pot.usual)} the month after`],
                  ["onwards", `${name} onwards`, "A new usual amount; earlier months keep theirs"],
                ] as const
              ).map(([scope, title, hint]) => (
                <button
                  key={scope}
                  role="radio"
                  aria-checked={editing.scope === scope}
                  onClick={() => setEditing({ ...editing, scope })}
                  className={`rounded-2xl px-4 py-2.5 text-left ring-1 ${editing.scope === scope ? "ring-2 ring-accent" : "ring-line"}`}
                >
                  <span className="block text-sm font-bold">{title}</span>
                  <span className="block text-xs text-ink-soft">{hint}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {hasChangeHere(editing.pot.id) && (
                <button
                  onClick={() => {
                    onChanges(removePotChange(changes, editing.pot.id, period.key));
                    setEditing(null);
                  }}
                  className="text-sm font-medium text-danger"
                >
                  Undo {name}'s change
                </button>
              )}
              <span className="flex-1" />
              <button onClick={() => setEditing(null)} className="rounded-xl px-3 py-2 text-sm font-medium text-ink-soft">
                Cancel
              </button>
              <button onClick={save} className="rounded-xl bg-accent px-5 py-2 text-sm font-bold text-on-accent">
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Pots for one month: amount, a one-month tag, and (when known) what was spent. */
export function PotRows({
  pots,
  spent,
  monthLabel,
  onTap,
}: {
  pots: PotInPeriod[];
  /** Spending by category in that month; null to leave spend out (a month still to come). */
  spent: Record<string, number> | null;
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
                  <span className="mr-1 rounded-full bg-accent/15 px-1.5 py-px text-[10px] font-bold text-accent">{monthLabel} only</span>
                )}
                {save
                  ? `${money(p.saved)} saved · carries over`
                  : p.only
                    ? `usually ${moneyWhole(p.usual)}`
                    : spent === null
                      ? "Planned"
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
                {save ? "target" : spent === null ? "planned" : over ? `over ${money(used - p.amount)}` : `${money(p.amount - used)} left`}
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
