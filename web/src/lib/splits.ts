import { createContext } from "react";
import type { Expense, Owes } from "./types";

/**
 * Splitting an expense. `amount` is always your own share, so budgets, jars and charts need no
 * special case. What was charged is your share plus what others owe or have paid back; cards,
 * duplicate checks and bills use that.
 */

type Splittable = { amount: number | null; split?: Owes[] | null };

const cents = (n: number) => Math.round(n * 100);

/** What isn't yours: still owed or paid back. A part you won't get back is your spending again. */
export const othersPart = (split?: Owes[] | null) =>
  (split ?? []).reduce((s, o) => s + (o.state === "lost" ? 0 : cents(o.amount)), 0) / 100;

/** What was charged. */
export const fullAmount = (e: Splittable) => (cents(e.amount ?? 0) + cents(othersPart(e.split))) / 100;

/** The change that gives an expense this split. The full amount stays the same unless you pass a new one. */
export const withSplit = (e: Splittable, split: Owes[], full = fullAmount(e)) => ({
  amount: (cents(full) - cents(othersPart(split))) / 100,
  split: split.length ? split : null,
});

export type SplitMode = "even" | "theirs" | "type";

/** What each of `n` people owes, in dollars. Odd cents of an even split are yours. */
export function shares(full: number, n: number, mode: "even" | "theirs"): number[] {
  if (!n) return [];
  const total = cents(full);
  const each = Math.floor(total / (mode === "even" ? n + 1 : n));
  const spare = mode === "even" ? 0 : total - each * n;
  return Array.from({ length: n }, (_, i) => (each + (i < spare ? 1 : 0)) / 100);
}

export type Debt = { expense: Expense; index: number; owes: Owes };

/** Every part of every split, newest expense first. */
export const debtsIn = (splits: Expense[]): Debt[] =>
  splits.flatMap((expense) => (expense.split ?? []).map((owes, index) => ({ expense, index, owes })));

export const totalOf = (debts: Debt[]) => debts.reduce((s, d) => s + cents(d.owes.amount), 0) / 100;

/** One entry per person and state: two part payments read as one amount paid. */
function tidy(split: Owes[]): Owes[] {
  const out: Owes[] = [];
  for (const o of split) {
    const same = out.find((x) => x.who === o.who && x.state === o.state);
    if (same) same.amount = (cents(same.amount) + cents(o.amount)) / 100;
    else out.push({ ...o });
  }
  return out;
}

/** How much of this person's part of an expense has been paid back. */
export const paidBy = (who: string, split?: Owes[] | null) =>
  (split ?? []).reduce((s, o) => s + (o.who === who && o.state === "paid" ? cents(o.amount) : 0), 0) / 100;

/** A person owes `amount` in all: what they've already paid stays paid, the rest is open. */
export function owing(who: string, amount: number, paid: number): Owes[] {
  const done = Math.min(cents(paid), cents(amount));
  const left = cents(amount) - done;
  return [
    ...(done > 0 ? [{ who, amount: done / 100, state: "paid" as const }] : []),
    ...(left > 0 ? [{ who, amount: left / 100, state: "open" as const }] : []),
  ];
}

/** Take a part payment off what someone owes, oldest expense first: the changed expenses. */
export function payPart(debts: Debt[], amount: number): Expense[] {
  let left = cents(amount);
  const out: Expense[] = [];
  for (const { expense, index, owes } of [...debts].reverse()) {
    const pay = Math.min(left, cents(owes.amount));
    if (pay <= 0) break;
    left -= pay;
    const split = tidy((expense.split ?? []).flatMap((o, i) => (i === index ? owing(o.who, o.amount, pay / 100) : [o])));
    out.push({ ...expense, ...withSplit(expense, split) });
  }
  return out;
}

/** Mark some parts as paid, lost or open again: the changed expenses, ready to save. */
export function settle(debts: Debt[], state: Owes["state"]): Expense[] {
  const out = new Map<string, Expense>();
  for (const { expense, index } of debts) {
    const e = out.get(expense.id) ?? expense;
    const split = (e.split ?? []).map((o, i) => (i === index ? { ...o, state } : o));
    out.set(e.id, { ...e, ...withSplit(e, split) });
  }
  // Tidied last: it changes the positions the loop goes by.
  return [...out.values()].map((e) => ({ ...e, split: tidy(e.split ?? []) }));
}

/** People you've split with, most recent first. */
export const peopleIn = (splits: Expense[]) => [...new Set(debtsIn(splits).map((d) => d.owes.who))];

/** Opens the split sheet for an expense, or the "Owed to you" screen. */
export const SplitContext = createContext<{ split: (e: Expense) => void; seeOwed: () => void } | null>(null);
