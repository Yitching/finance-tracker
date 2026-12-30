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

/** Mark some parts as paid, lost or open again: the changed expenses, ready to save. */
export function settle(debts: Debt[], state: Owes["state"]): Expense[] {
  const out = new Map<string, Expense>();
  for (const { expense, index } of debts) {
    const e = out.get(expense.id) ?? expense;
    const split = (e.split ?? []).map((o, i) => (i === index ? { ...o, state } : o));
    out.set(e.id, { ...e, ...withSplit(e, split) });
  }
  return [...out.values()];
}

/** People you've split with, most recent first. */
export const peopleIn = (splits: Expense[]) => [...new Set(debtsIn(splits).map((d) => d.owes.who))];

/** Opens the split sheet for an expense, or the "Owed to you" screen. */
export const SplitContext = createContext<{ split: (e: Expense) => void; seeOwed: () => void } | null>(null);
