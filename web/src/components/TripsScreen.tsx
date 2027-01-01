import { whyFailed } from "../lib/net";
import { useEffect, useMemo, useState } from "react";
import { dateValue, money, moneyWhole } from "../lib/money";
import { tripDates, tripStats, type Trip, type TripDraft } from "../lib/trips";
import { CATEGORY_EMOJI, type Expense, type ExpensePatch } from "../lib/types";
import { categoryBar, categoryChip } from "../lib/categoryStyle";
import { RecentList } from "./RecentList";

const EMOJIS = ["✈️", "🏝️", "🗻", "🏙️", "🎿", "🚗", "🏕️", "🎒"];
const field = "w-full rounded-xl bg-bg px-3 py-2 text-sm outline-none ring-1 ring-line focus:ring-accent";

/**
 * Trips: a list of your trips, and each trip's own page with its budget, a daily
 * allowance while you're away, where the money went, and every expense in it.
 */
export function TripsScreen({
  trips,
  openTripId,
  onOpenTrip,
  onSave,
  onDelete,
  loadExpenses,
  reloadKey,
  onDeleteExpense,
  onUpdateExpense,
}: {
  trips: Trip[];
  openTripId: string | null;
  onOpenTrip: (id: string | null) => void;
  onSave: (draft: TripDraft) => Promise<Trip>;
  onDelete: (id: string) => Promise<void>;
  loadExpenses: (tripId: string) => Promise<Expense[]>;
  /** Changes whenever the ledger reloads, so trip totals stay current. */
  reloadKey: unknown;
  onDeleteExpense: (e: Expense) => void;
  onUpdateExpense: (id: string, patch: ExpensePatch) => void;
}) {
  const [editing, setEditing] = useState<TripDraft | null>(null);
  // A trip missing here hasn't loaded: its spending is unknown, not $0.
  const [failed, setFailed] = useState<string[]>([]);
  const [all, setAll] = useState<Record<string, Expense[]>>({});
  const trip = trips.find((t) => t.id === openTripId) ?? null;

  // Every trip's expenses, for the totals on the list and the open trip's page.
  useEffect(() => {
    let alive = true;
    void Promise.all(trips.map(async (t) => [t.id, await loadExpenses(t.id).catch(() => null)] as const)).then((pairs) => {
      if (!alive) return;
      setFailed(pairs.filter(([, rows]) => !rows).map(([id]) => id));
      setAll((old) => ({ ...old, ...Object.fromEntries(pairs.filter(([, rows]) => rows)) }) as Record<string, Expense[]>);
    });
    return () => {
      alive = false;
    };
  }, [trips, loadExpenses, reloadKey]);

  if (editing) {
    return (
      <TripEditor
        draft={editing}
        onCancel={() => setEditing(null)}
        onSave={async (d) => {
          const saved = await onSave(d);
          setEditing(null);
          onOpenTrip(saved.id);
        }}
        onDelete={
          editing.id
            ? async () => {
                await onDelete(editing.id!);
                setEditing(null);
                onOpenTrip(null);
              }
            : undefined
        }
      />
    );
  }

  if (trip && !all[trip.id]) {
    return (
      <p className="rounded-3xl bg-card px-4 py-6 text-center text-ink-soft">
        {failed.includes(trip.id) ? `Couldn't load ${trip.name}. It'll show once there's a connection.` : "Loading…"}
      </p>
    );
  }
  if (trip) {
    return (
      <TripPage
        trip={trip}
        expenses={all[trip.id]}
        onEdit={() => setEditing({ ...trip })}
        onDeleteExpense={onDeleteExpense}
        onUpdateExpense={onUpdateExpense}
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">
        Trip spending stays out of your monthly budget, Safe to spend and insights. Foreign charges from YouTrip,
        Revolut or your cards during a trip are filed under it, converted to SGD.
      </p>
      <button
        onClick={() => {
          const today = dateValue();
          setEditing({ name: "", emoji: "✈️", start_date: today, end_date: today, budget: null });
        }}
        className="bg-pop-gradient w-full rounded-2xl px-4 py-3 font-bold text-on-pop shadow-md transition active:scale-[0.98]"
      >
        + Plan a trip
      </button>
      {trips.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-faint">No trips yet.</p>
      ) : (
        <ul className="space-y-3">
          {trips.map((t) => {
            const s = tripStats(t, all[t.id] ?? []);
            return (
              <li key={t.id}>
                <button
                  onClick={() => onOpenTrip(t.id)}
                  className="flex w-full items-center gap-3 rounded-3xl bg-card p-4 text-left shadow-sm ring-1 ring-line transition active:scale-[0.99]"
                >
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-bg text-2xl">{t.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold break-words">{t.name}</span>
                    <span className="block text-xs text-ink-soft">
                      {tripDates(t)} ·{" "}
                      {s.status === "on" ? `day ${s.dayOf} of ${s.days}` : s.status === "upcoming" ? "upcoming" : `${s.days} days`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-bold tabular-nums">{all[t.id] ? money(s.spent) : "–"}</span>
                    {t.budget !== null && (
                      <span className="block text-xs text-ink-faint tabular-nums">of {moneyWhole(t.budget)}</span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function TripPage({
  trip,
  expenses,
  onEdit,
  onDeleteExpense,
  onUpdateExpense,
}: {
  trip: Trip;
  expenses: Expense[];
  onEdit: () => void;
  onDeleteExpense: (e: Expense) => void;
  onUpdateExpense: (id: string, patch: ExpensePatch) => void;
}) {
  const s = tripStats(trip, expenses);
  const byCategory = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [expenses]);
  const used = trip.budget ? Math.min(1, s.spent / trip.budget) : 0;

  return (
    <div className="space-y-5">
      <section className="bg-pop-gradient animate-fade-up rounded-3xl p-5 text-on-pop shadow-lg shadow-pink-200/60 dark:shadow-none">
        <div className="flex items-start gap-3">
          <span className="text-4xl">{trip.emoji}</span>
          <div className="min-w-0 flex-1">
            <div className="text-xl font-extrabold break-words">{trip.name}</div>
            <div className="text-sm text-on-pop">
              {tripDates(trip)} ·{" "}
              {s.status === "on" ? `day ${s.dayOf} of ${s.days}` : s.status === "upcoming" ? "starts soon" : `${s.days} days`}
            </div>
          </div>
          <button onClick={onEdit} className="rounded-full bg-black/15 px-3 py-1.5 text-xs font-bold">
            Edit
          </button>
        </div>
        <div className="mt-4 text-4xl font-extrabold tracking-tight tabular-nums">{money(s.spent)}</div>
        <div className="text-sm text-on-pop">
          {trip.budget === null
            ? "spent so far"
            : s.left !== null && s.left >= 0
              ? `of ${moneyWhole(trip.budget)} · ${money(s.left)} left`
              : `of ${moneyWhole(trip.budget)} · ${money(-(s.left ?? 0))} over`}
        </div>
        {trip.budget !== null && (
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-on-pop/30" aria-hidden>
            <div className="h-full rounded-full bg-on-pop" style={{ width: `${used * 100}%` }} />
          </div>
        )}
        {s.perDayLeft !== null && s.status !== "done" && (
          <p className="mt-3 rounded-2xl bg-black/15 px-3 py-2 text-sm">
            {s.status === "on" ? (
              <>
                <b className="tabular-nums">{money(s.perDayLeft)}</b> a day for the {s.daysLeft} day{s.daysLeft === 1 ? "" : "s"}{" "}
                left, today included.
              </>
            ) : (
              <>
                About <b className="tabular-nums">{money(s.perDayLeft)}</b> a day over {s.days} days.
              </>
            )}
          </p>
        )}
      </section>

      {byCategory.length > 0 && (
        <section className="rounded-3xl bg-card p-5 shadow-sm ring-1 ring-line">
          <h2 className="font-bold">Where it went</h2>
          <div className="mt-3 space-y-3">
            {byCategory.map(([category, amount]) => (
              <div key={category}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    <span className={`grid size-8 place-items-center rounded-xl ${categoryChip(category)}`}>
                      {CATEGORY_EMOJI[category] ?? "📦"}
                    </span>
                    {category}
                  </span>
                  <span className="text-ink-soft tabular-nums">{money(amount)}</span>
                </div>
                <div className="mt-1 h-2.5 rounded-full bg-bg">
                  <div className={`h-full rounded-full ${categoryBar(category)}`} style={{ width: `${(amount / byCategory[0][1]) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {expenses.length ? (
        <RecentList expenses={expenses} onDelete={onDeleteExpense} onUpdate={onUpdateExpense} />
      ) : (
        <p className="rounded-3xl bg-card p-5 text-sm text-ink-soft ring-1 ring-line">
          Nothing in this trip yet. While it's on, quick add logs here (look for the ✈️ switch above the input), and
          foreign charges from your cards, YouTrip or Revolut are filed here. For anything else, like flights booked
          earlier, tap the expense and choose this trip.
        </p>
      )}
    </div>
  );
}

function TripEditor({
  draft,
  onSave,
  onCancel,
  onDelete,
}: {
  draft: TripDraft;
  onSave: (d: TripDraft) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => Promise<void>;
}) {
  const [d, setD] = useState(draft);
  const [budgetText, setBudgetText] = useState(draft.budget ? String(draft.budget) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function save() {
    const budget = budgetText.trim() ? Number(budgetText) : null;
    if (!d.name.trim()) return setError("Give the trip a name, like Japan.");
    if (d.end_date < d.start_date) return setError("The trip ends before it starts.");
    if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) return setError("Budget should be a number over $0, or empty.");
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...d, name: d.name.trim(), budget: budget === null ? null : Math.round(budget * 100) / 100 });
    } catch (e) {
      setError(`${whyFailed(e)} Your trip wasn't saved, so try again in a bit.`);
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
      <h2 className="text-lg font-semibold">{draft.id ? "Edit trip" : "Plan a trip"}</h2>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Trip icon">
        {EMOJIS.map((e) => (
          <button
            key={e}
            role="radio"
            aria-checked={d.emoji === e}
            onClick={() => setD({ ...d, emoji: e })}
            className={`grid size-10 place-items-center rounded-xl text-xl ring-1 ${d.emoji === e ? "bg-ink ring-ink" : "bg-bg ring-line"}`}
          >
            {e}
          </button>
        ))}
      </div>
      <label className="block text-xs text-ink-soft">
        Name
        <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} maxLength={60} placeholder="e.g. Japan" className={`${field} mt-1`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-ink-soft">
          From
          <input type="date" value={d.start_date} onChange={(e) => e.target.value && setD({ ...d, start_date: e.target.value })} className={`${field} mt-1`} />
        </label>
        <label className="text-xs text-ink-soft">
          To
          <input type="date" value={d.end_date} onChange={(e) => e.target.value && setD({ ...d, end_date: e.target.value })} className={`${field} mt-1`} />
        </label>
      </div>
      <label className="block text-xs text-ink-soft">
        Budget in SGD (optional)
        <input value={budgetText} onChange={(e) => setBudgetText(e.target.value)} inputMode="decimal" placeholder="e.g. 2000" className={`${field} mt-1 tabular-nums`} />
      </label>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {onDelete &&
          (confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">
              <span className="text-ink-soft">Delete? Its expenses go back to everyday spending.</span>
              <button disabled={busy} onClick={() => void onDelete()} className="font-bold text-danger">
                Delete
              </button>
            </span>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="text-sm font-medium text-danger">
              Delete trip
            </button>
          ))}
        <span className="flex-1" />
        <button onClick={onCancel} className="rounded-xl px-3 py-2 text-sm font-medium text-ink-soft">
          Cancel
        </button>
        <button disabled={busy} onClick={() => void save()} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-60">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}
