import { useCallback, useEffect, useState } from "react";
import { isNewerHere, saveSetting } from "./saveSetting";
import { supabase } from "./supabase";

/**
 * Pots: mini-budgets inside the monthly cap.
 *
 * A spending pot caps one category for the current period (e.g. Eating out →
 * Food, $350). Progress comes from real spending, so it fills, warns and tips
 * over as you log. A saving pot is a target you top up yourself (e.g. Furano
 * fun money, $500) — it isn't tied to a category.
 */

export type PotKind = "spend" | "save";

export type Pot = {
  id: string;
  name: string;
  emoji: string;
  kind: PotKind;
  /** Spending pots only: the category this pot tracks. */
  category: string | null;
  /** The cap (spending) or the target (saving), in SGD. */
  amount: number;
  /** Saving pots only: how much has been put in so far. */
  saved: number;
  /** The first and last month ("YYYY-MM") it's in; absent = no limit. A Christmas pot can be in December alone. */
  from?: string;
  to?: string;
};

/** Is this pot in that month? */
export const inMonth = (p: Pot, period: string) => (!p.from || p.from <= period) && (!p.to || p.to >= period);

export const DEFAULT_POTS: Pot[] = [
  { id: "eating-out", name: "Eating out", emoji: "🍜", kind: "spend", category: "Food", amount: 350, saved: 0 },
  { id: "groceries", name: "Groceries", emoji: "🛒", kind: "spend", category: "Groceries", amount: 200, saved: 0 },
  { id: "fun", name: "Fun stuff", emoji: "🛍️", kind: "spend", category: "Shopping", amount: 250, saved: 0 },
  { id: "furano", name: "Furano fun money", emoji: "✈️", kind: "save", category: null, amount: 500, saved: 0 },
];

function isPot(value: unknown): value is Pot {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id) return false;
  if (typeof p.name !== "string" || !p.name.trim()) return false;
  if (typeof p.emoji !== "string" || !p.emoji) return false;
  if (p.kind !== "spend" && p.kind !== "save") return false;
  if (p.kind === "spend" && (typeof p.category !== "string" || !p.category)) return false;
  if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0) return false;
  if ([p.from, p.to].some((m) => m !== undefined && !(typeof m === "string" && /^\d{4}-\d{2}$/.test(m)))) return false;
  if (typeof p.saved !== "number" || !Number.isFinite(p.saved) || p.saved < 0) return false;
  return true;
}

function sanitize(value: unknown): Pot[] | null {
  if (!Array.isArray(value)) return null;
  const pots = value.filter(isPot);
  // A stored list that lost everything is treated as "never set", so the
  // defaults show instead of an empty screen.
  return pots.length === value.length ? pots : pots.length ? pots : null;
}

const POTS_KEY = "lazy-ledger.pots";

function cached(): Pot[] | null {
  try {
    return sanitize(JSON.parse(localStorage.getItem(POTS_KEY) ?? "null"));
  } catch {
    return null;
  }
}

function cache(pots: Pot[]) {
  try {
    localStorage.setItem(POTS_KEY, JSON.stringify(pots));
  } catch {
    // Private mode: the database copy still works.
  }
}

/** Pots, synced via user_settings. Defaults until you save your own. */
export function usePots() {
  const [pots, setPots] = useState<Pot[]>(() => cached() ?? DEFAULT_POTS);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("pots")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("pots")) return; // e.g. migration not pushed yet: keep the cached value
        const next = sanitize(data?.pots);
        if (next === null) return; // never set: keep defaults
        setPots(next);
        cache(next);
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: Pot[]) => {
    const clean = next.filter(isPot);
    setPots(clean);
    cache(clean);
    await saveSetting("pots", clean);
  }, []);

  /** Add money to a saving pot (and persist it). */
  const addToPot = useCallback(
    async (id: string, amount: number) => {
      const next = pots.map((p) =>
        p.id === id && p.kind === "save" ? { ...p, saved: Math.round((p.saved + amount) * 100) / 100 } : p,
      );
      await save(next);
    },
    [pots, save],
  );

  return [pots, save, addToPot] as const;
}

// ── Month-by-month amounts ─────────────────────────────────────────────────────

/** The whole month's budget changes by month exactly like a pot, so it's kept in the same list under this id. */
export const BUDGET_ID = "@budget";

/**
 * A change to a pot's amount (or the whole budget's): for one period only ("Just December"), or from a period
 * onwards ("December onwards", a new usual amount). Earlier periods keep theirs, so a
 * month's pots never change after the fact.
 */
export type PotChange = { pot: string; period: string; amount: number; scope: "only" | "onwards" };

/** A pot as it stands in one period. */
export type PotInPeriod = Pot & {
  /** This period's amount differs from its usual one just for this period. */
  only: boolean;
  /** The usual amount in this period (what it goes back to after a one-period change). */
  usual: number;
  /** The pot itself is only in this period. */
  single: boolean;
};

function usualFor(id: string, base: number, period: string, changes: PotChange[]) {
  const latest = changes
    .filter((c) => c.pot === id && c.scope === "onwards" && c.period <= period)
    .sort((a, b) => (a.period < b.period ? 1 : -1))[0];
  return latest ? latest.amount : base;
}

/** What a pot (or the budget) comes to in `period`, starting from its amount before any changes. */
export function amountIn(id: string, base: number, period: string, changes: PotChange[]) {
  const usual = usualFor(id, base, period, changes);
  const only = changes.find((c) => c.pot === id && c.scope === "only" && c.period === period);
  return { amount: only ? only.amount : usual, only: !!only, usual };
}

/** The pots in `period` ("YYYY-MM"), with their amounts for it. */
export function potsFor(pots: Pot[], period: string, changes: PotChange[]): PotInPeriod[] {
  return pots
    .filter((p) => inMonth(p, period))
    .map((p) => ({ ...p, ...amountIn(p.id, p.amount, period, changes), single: p.from === period && p.to === period }));
}

/** Record a change; a new usual amount from a period replaces later one-period changes. */
export function applyPotChange(changes: PotChange[], change: PotChange): PotChange[] {
  let next = changes.filter((c) => !(c.pot === change.pot && c.period === change.period));
  if (change.scope === "onwards") next = next.filter((c) => !(c.pot === change.pot && c.period > change.period));
  return [...next, change];
}

/** Take a pot out of `period` and every later one. Months before that keep it; with none, it's deleted. */
export function removePotFrom(pots: Pot[], changes: PotChange[], id: string, period: string, before: string) {
  const pot = pots.find((p) => p.id === id);
  if (!pot) return { pots, changes };
  return inMonth(pot, before)
    ? {
        pots: pots.map((p) => (p.id === id ? { ...p, to: before } : p)),
        changes: changes.filter((c) => c.pot !== id || c.period < period),
      }
    : { pots: pots.filter((p) => p.id !== id), changes: changes.filter((c) => c.pot !== id) };
}

const isChange = (v: unknown): v is PotChange => {
  const c = v as Record<string, unknown> | null;
  return (
    !!c &&
    typeof c.pot === "string" &&
    typeof c.period === "string" &&
    /^\d{4}-\d{2}$/.test(c.period) &&
    typeof c.amount === "number" &&
    Number.isFinite(c.amount) &&
    c.amount > 0 &&
    (c.scope === "only" || c.scope === "onwards")
  );
};

const CHANGES_KEY = "lazy-ledger.pot-changes";

/** Month-by-month pot changes, synced via user_settings. */
export function usePotChanges() {
  const [changes, setChanges] = useState<PotChange[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CHANGES_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter(isChange) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("pot_changes")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("pot_changes") || !Array.isArray(data?.pot_changes)) return;
        const next = data.pot_changes.filter(isChange);
        setChanges(next);
        try {
          localStorage.setItem(CHANGES_KEY, JSON.stringify(next));
        } catch {
          // Private mode: the database copy still works.
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: PotChange[]) => {
    setChanges(next);
    try {
      localStorage.setItem(CHANGES_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the database copy still works.
    }
    await saveSetting("pot_changes", next);
  }, []);

  return [changes, save] as const;
}
