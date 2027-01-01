import { useState } from "react";
import { cardFor, type Card } from "../lib/cards";
import { money } from "../lib/money";
import { fullAmount, othersPart, owing, paidBy, shares, withSplit, type SplitMode } from "../lib/splits";
import type { Expense, Owes } from "../lib/types";
import { Sheet } from "./Sheet";

type Props = {
  expense: Expense;
  /** People you've split with before. */
  people: string[];
  cards: Card[];
  onSave: (split: Owes[]) => void;
  onClose: () => void;
};

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

/** Who you paid for, and how much of it is theirs. */
export function SplitSheet({ expense, people, cards, onSave, onClose }: Props) {
  const full = fullAmount(expense);
  const card = cardFor(expense, cards);
  // Parts you've given up on stay as they are, unless you pick that person again.
  const kept = (expense.split ?? []).filter((o) => o.state !== "lost");
  // Someone who paid part of it has two entries, paid and open: here they're one amount.
  const before = [...new Set(kept.map((o) => o.who))].map((who) => ({
    who,
    amount: othersPart(kept.filter((o) => o.who === who)),
    paid: paidBy(who, kept),
  }));
  const lost = (expense.split ?? []).filter((o) => o.state === "lost");
  const [names, setNames] = useState(() => [...new Set([...before.map((o) => o.who), ...people])]);
  const [who, setWho] = useState(before.map((o) => o.who));
  const [mode, setMode] = useState<SplitMode>(() => {
    const now = before.map((o) => o.amount);
    if (!now.length || same(now, shares(full, now.length, "even"))) return "even";
    return same(now, shares(full, now.length, "theirs")) ? "theirs" : "type";
  });
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(before.map((o) => [o.who, String(o.amount)])));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const amounts =
    mode === "type" ? who.map((p) => Math.round(Number((typed[p] ?? "").replace(",", ".")) * 100) / 100) : shares(full, who.length, mode);
  const paidOf = (p: string) => before.find((o) => o.who === p)?.paid ?? 0;
  const split: Owes[] = [
    ...lost.filter((o) => !who.includes(o.who) || before.some((b) => b.who === o.who)),
    // What someone already paid stays paid.
    ...who.flatMap((p, i) => owing(p, amounts[i], paidOf(p))),
  ];
  const yours = withSplit(expense, split, full).amount;
  const ok = who.length > 0 && amounts.every((n) => n > 0) && yours >= 0;

  const addName = () => {
    const typedName = name.trim();
    setAdding(false);
    setName("");
    if (!typedName) return;
    // "sis" is the Sis you already have.
    const known = names.find((n) => n.toLowerCase() === typedName.toLowerCase()) ?? typedName;
    if (!names.includes(known)) setNames([...names, known]);
    if (!who.includes(known)) setWho([...who, known]);
  };
  const pill = (on: boolean) =>
    `min-h-11 max-w-full truncate rounded-full px-4 text-sm font-semibold ring-1 transition active:scale-95 ${on ? "bg-ink text-bg ring-ink" : "bg-bg ring-line"}`;

  return (
    <Sheet label={`Split ${expense.item}`} onClose={onClose} onSubmit={() => ok && onSave(split)}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-extrabold break-words">Split {expense.item}</h2>
          <p className="text-sm text-ink-soft tabular-nums">
            {money(full)}
            {card && ` · 💳 ${card.name}`}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-full ring-1 ring-line">
          ✕
        </button>
      </div>

      <div>
        <p className="mb-2 text-sm font-bold">Who with?</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Who with">
          {names.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={who.includes(p)}
              onClick={() => setWho(who.includes(p) ? who.filter((x) => x !== p) : [...who, p])}
              className={pill(who.includes(p))}
            >
              {p}
            </button>
          ))}
          {adding ? (
            <span className="flex items-center gap-1">
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault(); // adds the name, doesn't save the split
                  addName();
                }}
                maxLength={30}
                placeholder="Name"
                aria-label="Name"
                className="h-11 w-32 rounded-full bg-bg px-4 text-base outline-none ring-1 ring-line focus:ring-accent"
              />
              <button type="button" onClick={addName} className="min-h-11 px-2 text-sm font-bold text-accent">
                Add
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className={pill(false)}>
              + Someone
            </button>
          )}
        </div>
      </div>

      {who.length === 0 ? (
        <p className="text-sm text-ink-soft">Pick who you paid for.</p>
      ) : (
        <>
          <div>
            <p className="mb-2 text-sm font-bold">How?</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="How">
              {(
                [
                  ["even", "Evenly"],
                  ["theirs", who.length > 1 ? "All theirs" : `All for ${who[0]}`],
                  ["type", "Type amounts"],
                ] as const
              ).map(([m, label]) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={pill(mode === m)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {mode === "type" &&
            who.map((p) => (
              <label key={p} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 break-words">{p} owes</span>
                <span className="flex w-32 shrink-0 items-center rounded-2xl bg-bg px-3 text-base font-bold ring-1 ring-line focus-within:ring-accent">
                  $
                  <input
                    value={typed[p] ?? ""}
                    onChange={(e) => setTyped({ ...typed, [p]: e.target.value })}
                    inputMode="decimal"
                    placeholder="0"
                    aria-label={`${p} owes`}
                    className="h-11 w-full min-w-0 bg-transparent pl-1 outline-none"
                  />
                </span>
              </label>
            ))}
          <div className="space-y-1.5 rounded-2xl bg-bg px-4 py-3 text-sm" aria-live="polite">
            {yours < 0 ? (
              <p className="font-bold text-danger">That adds up to more than {money(full)}.</p>
            ) : (
              <>
                <p className="flex justify-between gap-3 text-base">
                  Counts in your budget <b className="tabular-nums">{money(Number.isFinite(yours) ? yours : full)}</b>
                </p>
                {who.map((p, i) => {
                  const amount = amounts[i] || 0;
                  const paid = Math.min(paidOf(p), amount);
                  const done = paid > 0 && paid === amount;
                  return (
                    <p key={p} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words tabular-nums">
                        {p} {done ? "paid you back" : paid > 0 ? `still owes you (paid ${money(paid)})` : "owes you"}
                      </span>
                      <b className="tabular-nums">{money(done ? amount : amount - paid)}</b>
                    </p>
                  );
                })}
                {card && (
                  <p className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">Counts on {card.name}</span> <b className="tabular-nums">{money(full)}</b>
                  </p>
                )}
              </>
            )}
          </div>
        </>
      )}

      <button disabled={!ok} className="bg-pop-gradient min-h-12 w-full rounded-2xl font-bold text-on-pop transition active:scale-[0.98] disabled:opacity-40">
        {before.length ? "Save split" : "Split it"}
      </button>
      {othersPart(expense.split) > 0 && (
        <button type="button" onClick={() => onSave([])} className="min-h-11 w-full text-sm font-bold text-ink-soft">
          Don't split this
        </button>
      )}
    </Sheet>
  );
}
