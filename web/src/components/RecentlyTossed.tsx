import { useCallback, useEffect, useState } from "react";
import { dayLabel, money } from "../lib/money";
import { supabase } from "../lib/supabase";
import { CATEGORY_EMOJI, type PendingExpense } from "../lib/types";

const DAYS = 30;
type Tossed = { id: string; expense: PendingExpense; tossed_at: string };

/** Charges tossed from the Inbox in the last 30 days, each with a way back. */
export function RecentlyTossed({ onPutBack }: { onPutBack: (e: PendingExpense) => Promise<void> }) {
  const [rows, setRows] = useState<Tossed[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("tossed_expenses")
      .select("*")
      .gt("tossed_at", new Date(Date.now() - DAYS * 86_400_000).toISOString())
      .order("tossed_at", { ascending: false });
    if (error) return setFailed("Couldn't load these. Check your connection.");
    setFailed(null);
    setRows(data as Tossed[]);
  }, []);
  useEffect(() => void load(), [load]);

  const putBack = async (row: Tossed) => {
    setBusy(row.id);
    setFailed(null);
    try {
      await onPutBack(row.expense);
      setRows((prev) => prev?.filter((r) => r.id !== row.id) ?? null);
    } catch {
      setFailed(`Couldn't put ${row.expense.item} back. Try again?`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-soft">
        What you toss from the Inbox stays here for {DAYS} days. Put back sends it to your Inbox again.
      </p>
      {failed && (
        <p role="alert" className="flex items-center gap-3 text-sm text-danger">
          <span className="flex-1">{failed}</span>
          {!rows && (
            <button onClick={() => void load()} className="font-bold text-accent">
              Try again
            </button>
          )}
        </p>
      )}
      {!rows ? (
        !failed && <div className="h-20 animate-pulse rounded-3xl bg-card" />
      ) : rows.length === 0 ? (
        <p className="rounded-3xl bg-card p-5 text-center text-ink-soft ring-1 ring-line">Nothing tossed lately.</p>
      ) : (
        <ul className="divide-y divide-line rounded-3xl bg-card px-4 ring-1 ring-line">
          {rows.map((row) => {
            const e = row.expense;
            return (
              <li key={row.id} className="flex items-center gap-3 py-3">
                <span aria-hidden className="text-2xl">
                  {CATEGORY_EMOJI[e.category] ?? "🧾"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{e.item}</span>
                  <span className="block text-sm text-ink-soft tabular-nums">
                    {e.amount === null ? "No amount" : money(Number(e.amount))} · {dayLabel(e.spent_at)}
                  </span>
                </span>
                <button
                  onClick={() => void putBack(row)}
                  disabled={busy !== null}
                  aria-label={`Put back ${e.item}`}
                  className="shrink-0 rounded-full bg-accent/15 px-4 py-2 text-sm font-semibold text-accent active:scale-95 disabled:opacity-50"
                >
                  {busy === row.id ? "…" : "Put back"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
