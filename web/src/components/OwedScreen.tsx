import { dayLabel, money } from "../lib/money";
import { debtsIn, totalOf, type Debt } from "../lib/splits";
import type { Expense, Owes } from "../lib/types";
import { ScreenHeader } from "./ScreenHeader";

const SETTLED = 20;
const isOpen = (d: Debt) => d.owes.state === "open";

/** Home: one quiet line while someone still owes you. */
export function OwedBanner({ splits, onOpen }: { splits: Expense[]; onOpen: () => void }) {
  const open = debtsIn(splits).filter(isOpen);
  const who = [...new Set(open.map((d) => d.owes.who))];
  if (!who.length) return null;
  return (
    <button
      onClick={onOpen}
      className="flex min-h-11 w-full items-center gap-2.5 rounded-2xl bg-card px-4 py-2 text-left text-sm font-bold transition active:scale-[0.98]"
    >
      <span aria-hidden className="text-lg">
        🤝
      </span>
      <span className="min-w-0 flex-1 break-words">
        {who.length === 1 ? `${who[0]} owes you` : `${who.length} people owe you`} <span className="tabular-nums">{money(totalOf(open))}</span>
      </span>
      <span className="text-accent">See</span>
    </button>
  );
}

type Props = {
  splits: Expense[];
  onSettle: (debts: Debt[], state: Owes["state"]) => void;
  onCopy: (text: string) => void;
  onBack: () => void;
};

/** Who owes you for what, and what's been settled. */
export function OwedScreen({ splits, onSettle, onCopy, onBack }: Props) {
  const all = debtsIn(splits);
  const open = all.filter(isOpen);
  const settled = all.filter((d) => !isOpen(d));
  const people = [...new Set(open.map((d) => d.owes.who))];

  return (
    <div className="flex-1 px-4 pb-32">
      <ScreenHeader title="Owed to you" onBack={onBack} />
      <div className="space-y-3">
        <p className="flex items-baseline justify-between gap-3 px-1 text-sm text-ink-soft">
          Not counted in your budget
          <b className="font-display text-2xl text-ink tabular-nums">{money(totalOf(open))}</b>
        </p>
        {people.length === 0 && <p className="rounded-3xl bg-card p-6 text-center text-ink-soft">Nobody owes you anything 🎉</p>}
        {people.map((who) => {
          const debts = open.filter((d) => d.owes.who === who);
          const total = money(totalOf(debts));
          return (
            <section key={who} aria-label={who} className="rounded-3xl bg-card p-4">
              <h2 className="flex items-baseline justify-between gap-3 text-lg font-bold">
                <span className="min-w-0 break-words">{who}</span>
                <span className="tabular-nums">{total}</span>
              </h2>
              <ul className="mt-1 text-sm text-ink-soft">
                {debts.map((d) => (
                  <li key={`${d.expense.id}-${d.index}`} className="flex items-center gap-3 py-1">
                    <span className="min-w-0 flex-1 break-words">
                      {d.expense.item} · {dayLabel(d.expense.spent_at)}
                    </span>
                    <span className="tabular-nums">{money(d.owes.amount)}</span>
                    {debts.length > 1 && (
                      <button
                        onClick={() => onSettle([d], "paid")}
                        aria-label={`${who} paid you back for ${d.expense.item}`}
                        className="min-h-11 px-1 font-bold text-accent"
                      >
                        Paid
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => onSettle(debts, "paid")}
                  className="min-h-11 flex-1 rounded-full bg-accent px-4 text-sm font-bold whitespace-nowrap text-on-accent transition active:scale-95"
                >
                  {debts.length > 1 ? "Paid me back in full" : "Paid me back"}
                </button>
                <button
                  onClick={() => onCopy(`Hi ${who}! ${listOf(debts.map((d) => d.expense.item))} came to ${total} for you. PayNow me when you can 🙂`)}
                  className="min-h-11 rounded-full px-4 text-sm font-bold whitespace-nowrap ring-1 ring-line transition active:scale-95"
                >
                  Copy reminder
                </button>
              </div>
              <button onClick={() => onSettle(debts, "lost")} className="-mb-2 min-h-11 text-xs text-ink-soft underline underline-offset-2">
                Not getting it back
              </button>
            </section>
          );
        })}
        {settled.length > 0 && (
          <section aria-label="Settled">
            <h2 className="mt-5 mb-1.5 px-1 text-sm font-bold text-ink-soft">Settled</h2>
            <ul className="divide-y divide-line rounded-3xl bg-card px-4">
              {settled.slice(0, SETTLED).map((d) => (
                <li key={`${d.expense.id}-${d.index}`} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 break-words">
                    {d.owes.who} · {d.expense.item}
                    <span className="block text-xs text-ink-soft">
                      {d.owes.state === "paid" ? "Paid back" : "Not paid back, now in your spending"}
                    </span>
                  </span>
                  <span className="tabular-nums">{money(d.owes.amount)}</span>
                  <button
                    onClick={() => onSettle([d], "open")}
                    aria-label={`Undo ${d.owes.who}, ${d.expense.item}`}
                    className="min-h-11 px-1 font-bold text-accent"
                  >
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

const listOf = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
