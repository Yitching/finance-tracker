import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { PeriodKey } from "./period";

/**
 * Recovery plans: when a period goes over budget, pay the overspend back by lowering the
 * next 1–3 periods' budgets by equal parts. While the over-budget period is still running
 * the plan keeps counting (amount null); once it ends, the app fixes the final amount.
 */

export type RecoveryPlan = {
  /** The period that went over, "YYYY-MM". */
  period: PeriodKey;
  months: 1 | 2 | 3;
  /** Final overspend in SGD, fixed once the period has ended; null while it's still running. */
  amount: number | null;
  created_at: string;
};

/** Whole months from period key a to key b ("2026-12" → "2027-02" is 2). */
export function monthsBetween(a: PeriodKey, b: PeriodKey) {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return yb * 12 + mb - (ya * 12 + ma);
}

/** Does this plan take money off `key`'s budget? (The periods right after the one that went over.) */
export const appliesTo = (plan: RecoveryPlan, key: PeriodKey) => {
  const d = monthsBetween(plan.period, key);
  return d >= 1 && d <= plan.months;
};

/**
 * A period's budget after recovery plans. `overspendOf` gives a still-running plan's live
 * overspend; it's only asked about periods before `key`, so it can't loop back here.
 */
export function budgetFor(
  key: PeriodKey,
  base: number,
  plans: RecoveryPlan[],
  overspendOf: (plan: RecoveryPlan) => number,
) {
  const off = plans
    .filter((p) => appliesTo(p, key))
    .reduce((sum, p) => sum + Math.max(0, p.amount ?? overspendOf(p)) / p.months, 0);
  return { budget: Math.max(0, Math.round((base - off) * 100) / 100), off: Math.round(off * 100) / 100 };
}

const isPlan = (v: unknown): v is RecoveryPlan => {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.period === "string" &&
    /^\d{4}-\d{2}$/.test(p.period) &&
    (p.months === 1 || p.months === 2 || p.months === 3) &&
    (p.amount === null || (typeof p.amount === "number" && Number.isFinite(p.amount) && p.amount >= 0)) &&
    typeof p.created_at === "string"
  );
};

const KEY = "lazy-ledger.recovery-plans";

function cached(): RecoveryPlan[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(isPlan) : [];
  } catch {
    return [];
  }
}

/** Your recovery plans, synced via user_settings. */
export function useRecoveryPlans() {
  const [plans, setPlans] = useState<RecoveryPlan[]>(cached);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("recovery_plans")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || !Array.isArray(data?.recovery_plans)) return;
        const next = data.recovery_plans.filter(isPlan);
        setPlans(next);
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          // Private mode: the database copy still works.
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: RecoveryPlan[]) => {
    setPlans(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private mode: the database copy still works.
    }
    const { data: session } = await supabase.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId) return;
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: userId, recovery_plans: next, updated_at: new Date().toISOString() });
    if (error) throw error;
  }, []);

  return [plans, save] as const;
}
