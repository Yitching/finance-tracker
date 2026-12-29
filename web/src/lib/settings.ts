import { useCallback, useEffect, useState } from "react";
import { BUDGET_ID } from "./pots";
import { isNewerHere, saveSetting } from "./saveSetting";
import { supabase } from "./supabase";
import type { PeriodEnds } from "./period";

// Cached locally so periods render correctly before the network answers.
const KEY = "lazy-ledger.statement-day";

function cached(): number | null {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n >= 1 && n <= 31 ? n : null;
  } catch {
    return null;
  }
}

function cache(day: number | null) {
  try {
    if (day) localStorage.setItem(KEY, String(day));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the database copy still works.
  }
}

/** Your card's statement day (1–31), or null for calendar months. Synced via user_settings. */
export function useStatementDay() {
  const [day, setDay] = useState<number | null>(() => cached());

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("statement_day")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("statement_day")) return; // e.g. migration not pushed yet: keep the cached value
        const next = data?.statement_day ?? null;
        setDay(next);
        cache(next);
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: number | null) => {
    setDay(next);
    cache(next);
    await saveSetting("statement_day", next);
  }, []);

  return [day, save] as const;
}

const BUDGET_KEY = "lazy-ledger.monthly-budget";
/** Used in sums while there's no budget to go by. Never shown as yours: see `unset`. */
export const DEFAULT_BUDGET = 1200;

function cachedBudget(): number | null {
  try {
    const n = Number(localStorage.getItem(BUDGET_KEY));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function cacheBudget(budget: number | null) {
  try {
    if (budget) localStorage.setItem(BUDGET_KEY, String(budget));
    else localStorage.removeItem(BUDGET_KEY);
  } catch {
    // Private mode: the database copy still works.
  }
}

/**
 * The budget from before any month was changed, in SGD. Null if you never set one. Changes since
 * are month by month (see `BUDGET_ID` in lib/pots.ts), so it's only saved when you first set one.
 * `unset` is true once your account has answered that there's no budget, for any month.
 */
export function useMonthlyBudget() {
  const [budget, setBudget] = useState<number | null>(() => cachedBudget());
  const [unset, setUnset] = useState(false);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("monthly_budget, pot_changes")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("monthly_budget")) return; // e.g. migration not pushed yet: keep the cached value
        const next = data?.monthly_budget == null ? null : Number(data.monthly_budget);
        if (next !== null && (!Number.isFinite(next) || next <= 0)) return;
        setBudget(next);
        cacheBudget(next);
        const changes: unknown[] = Array.isArray(data?.pot_changes) ? data.pot_changes : [];
        setUnset(next === null && !changes.some((c) => (c as { pot?: unknown } | null)?.pot === BUDGET_ID));
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: number) => {
    setBudget(next);
    cacheBudget(next);
    setUnset(false);
    await saveSetting("monthly_budget", next);
  }, []);

  return [budget, unset, save] as const;
}

const ENDS_KEY = "lazy-ledger.period-ends";

/** Only well-formed entries: "YYYY-MM" → "YYYY-MM-DD". */
function cleanEnds(value: unknown): PeriodEnds | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: PeriodEnds = {};
  for (const [k, v] of Object.entries(value)) {
    if (/^\d{4}-\d{2}$/.test(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = v;
  }
  return out;
}

function cachedEnds(): PeriodEnds {
  try {
    return cleanEnds(JSON.parse(localStorage.getItem(ENDS_KEY) ?? "null")) ?? {};
  } catch {
    return {};
  }
}

/** Periods you ended early when the statement came out. Synced via user_settings. */
export function usePeriodEnds() {
  const [ends, setEnds] = useState<PeriodEnds>(cachedEnds);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("period_ends")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("period_ends")) return; // e.g. migration not pushed yet: keep the cached value
        const next = cleanEnds(data?.period_ends);
        if (!next) return;
        setEnds(next);
        try {
          localStorage.setItem(ENDS_KEY, JSON.stringify(next));
        } catch {
          // Private mode: the database copy still works.
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: PeriodEnds) => {
    setEnds(next);
    try {
      localStorage.setItem(ENDS_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the database copy still works.
    }
    await saveSetting("period_ends", next);
  }, []);

  return [ends, save] as const;
}
