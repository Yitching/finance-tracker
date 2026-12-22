import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { CATEGORIES, CATEGORY_EMOJI } from "./types";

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
};

export const DEFAULT_POTS: Pot[] = [
  { id: "eating-out", name: "Eating out", emoji: "🍜", kind: "spend", category: "Food", amount: 350, saved: 0 },
  { id: "groceries", name: "Groceries", emoji: "🛒", kind: "spend", category: "Groceries", amount: 200, saved: 0 },
  { id: "fun", name: "Fun stuff", emoji: "🛍️", kind: "spend", category: "Shopping", amount: 250, saved: 0 },
  { id: "furano", name: "Furano fun money", emoji: "✈️", kind: "save", category: null, amount: 500, saved: 0 },
];

export const SAVE_EMOJIS = ["✈️", "🎿", "🏖️", "🎁", "💰", "🧳", "🏠", "🚗"];

/** Emoji to use when a new spending pot doesn't pick one. */
export function emojiForCategory(category: string): string {
  return CATEGORY_EMOJI[category] ?? "🫙";
}

function isPot(value: unknown): value is Pot {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id) return false;
  if (typeof p.name !== "string" || !p.name.trim()) return false;
  if (typeof p.emoji !== "string" || !p.emoji) return false;
  if (p.kind !== "spend" && p.kind !== "save") return false;
  if (p.kind === "spend" && (typeof p.category !== "string" || !CATEGORIES.includes(p.category as (typeof CATEGORIES)[number]))) return false;
  if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0) return false;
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
        if (!alive || error) return; // e.g. migration not pushed yet: keep the cached value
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
    const { data: session } = await supabase.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId) return;
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: userId, pots: clean, updated_at: new Date().toISOString() });
    if (error) throw error;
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

/**
 * A change to a pot's amount: for one period only ("Just December"), or from a period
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
};

function usualFor(pot: Pot, period: string, changes: PotChange[]) {
  const latest = changes
    .filter((c) => c.pot === pot.id && c.scope === "onwards" && c.period <= period)
    .sort((a, b) => (a.period < b.period ? 1 : -1))[0];
  return latest ? latest.amount : pot.amount;
}

/** Every pot with its amount for `period` ("YYYY-MM"). */
export function potsFor(pots: Pot[], period: string, changes: PotChange[]): PotInPeriod[] {
  return pots.map((p) => {
    const usual = usualFor(p, period, changes);
    const only = changes.find((c) => c.pot === p.id && c.scope === "only" && c.period === period);
    return { ...p, amount: only ? only.amount : usual, only: !!only, usual };
  });
}

/** Record a change; a new usual amount from a period replaces later one-period changes. */
export function applyPotChange(changes: PotChange[], change: PotChange): PotChange[] {
  let next = changes.filter((c) => !(c.pot === change.pot && c.period === change.period));
  if (change.scope === "onwards") next = next.filter((c) => !(c.pot === change.pot && c.period > change.period));
  return [...next, change];
}

/** Undo a one-period change, or a new usual amount, set in `period`. */
export const removePotChange = (changes: PotChange[], pot: string, period: string) =>
  changes.filter((c) => !(c.pot === pot && c.period === period));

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
        if (!alive || error || !Array.isArray(data?.pot_changes)) return;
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
    const { data: session } = await supabase.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId) return;
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: userId, pot_changes: next, updated_at: new Date().toISOString() });
    if (error) throw error;
  }, []);

  return [changes, save] as const;
}
