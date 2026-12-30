import { useContext, useMemo, useState } from "react";
import { dateValue, dayLabel, money, onDay } from "../lib/money";
import { CATEGORY_EMOJI, type Expense, type ExpensePatch } from "../lib/types";
import { categoryChip } from "../lib/categoryStyle";
import { CategoryPicker } from "./CategoryPicker";
import { DayPicker } from "./DayPicker";
import { CardsContext, cardFor } from "../lib/cards";
import { BANK_SOURCES, CadenceContext, RepeatContext } from "../lib/recurringExpenses";
import { RecurringTag, RepeatIcon } from "./RepeatIcon";
import { foreignMoney, TripsContext } from "../lib/trips";

type Props = {
  expenses: Expense[];
  onDelete: (e: Expense) => void;
  onUpdate: (id: string, patch: ExpensePatch) => void;
  /** Most rows to show; omit to show everything (the Spending screen). */
  limit?: number;
  /** This week's total, shown beside the first day (Home). */
  week?: number;
};

export function RecentList({ expenses, onDelete, onUpdate, limit, week = 0 }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const cadenceOf = useContext(CadenceContext);

  const groups = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of limit ? expenses.slice(0, limit) : expenses) {
      const label = dayLabel(e.spent_at);
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(e);
    }
    return [...map.entries()];
  }, [expenses, limit]);

  if (!groups.length) {
    return (
      <div className="animate-fade-up py-10 text-center text-ink-soft">
        <div className="text-5xl">🌱</div>
        <p className="mt-3 font-medium">Nothing yet. Type your last purchase below.</p>
        <p className="mt-1 text-sm text-ink-faint">Try: "kopi 1.8 and kaya toast 2.5"</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {groups.map(([label, rows], gi) => (
        <section key={label} className="animate-fade-up" style={{ animationDelay: `${Math.min(gi, 4) * 70}ms` }}>
          <div className="mb-1.5 flex items-baseline justify-between px-2 text-xs font-bold tracking-wide text-ink-faint uppercase">
            <span>
              {label}
              {gi === 0 && week > 0 && <span className="font-semibold tracking-normal normal-case tabular-nums"> · {money(week)} this week</span>}
            </span>
            <span className="normal-case tabular-nums">{money(rows.reduce((s, r) => s + r.amount, 0))}</span>
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-3xl bg-card">
            {rows.map((e) =>
              openId === e.id ? (
                <EditRow
                  key={e.id}
                  expense={e}
                  onDone={() => setOpenId(null)}
                  onDelete={() => {
                    setOpenId(null);
                    onDelete(e);
                  }}
                  onSave={(patch) => {
                    onUpdate(e.id, patch);
                    setOpenId(null);
                  }}
                />
              ) : (
                <li key={e.id}>
                  <button
                    onClick={() => setOpenId(e.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-bg active:scale-[0.99]"
                  >
                    <span className={`grid size-10 shrink-0 place-items-center rounded-2xl text-xl ${categoryChip(e.category)}`}>
                      {CATEGORY_EMOJI[e.category] ?? "📦"}
                    </span>
                    <span className="min-w-0 flex-1">
                      {/* The full name, wrapping onto more lines when it's long. */}
                      <span className="block font-medium break-words">{e.item}</span>
                      {e.original_currency && e.original_amount != null && (
                        <span className="block text-xs text-ink-faint tabular-nums">{foreignMoney(e.original_amount, e.original_currency)}</span>
                      )}
                      {e.recurring_id && <RecurringTag cadence={cadenceOf[e.recurring_id]} />}
                      {e.note && <span className="block truncate text-xs text-ink-soft">📝 {e.note}</span>}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{money(e.amount)}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        </section>
      ))}
    </div>
  );
}

function EditRow({
  expense,
  onSave,
  onDelete,
  onDone,
}: {
  expense: Expense;
  onSave: (patch: ExpensePatch) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const [item, setItem] = useState(expense.item);
  const [amount, setAmount] = useState(String(expense.amount));
  const [category, setCategory] = useState(expense.category);
  const [day, setDay] = useState(dateValue(new Date(expense.spent_at)));
  const [note, setNote] = useState(expense.note ?? "");
  const cards = useContext(CardsContext);
  // "none" = you said no card, which also overrides a match from the bank alert.
  const initialCard = expense.card ?? cardFor(expense, cards)?.id ?? "none";
  const [card, setCard] = useState(initialCard);
  const trips = useContext(TripsContext);
  const [trip, setTrip] = useState<string | null>(expense.trip_id ?? null);
  const repeat = useContext(RepeatContext);
  const canRepeat = !!repeat && !expense.recurring_id;
  // Bank charges arrive by themselves: mark them as recurring instead of adding copies.
  const fromBank = BANK_SOURCES.includes(expense.source);

  return (
    <li className="space-y-3 bg-bg/60 px-4 py-3">
      <div className="flex gap-2">
        <input
          value={item}
          onChange={(e) => setItem(e.target.value)}
          className="min-w-0 flex-1 rounded-xl bg-card px-3 py-2 outline-none ring-1 ring-line focus:ring-accent"
        />
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          className="w-24 rounded-xl bg-card px-3 py-2 text-right tabular-nums outline-none ring-1 ring-line focus:ring-accent"
        />
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={280}
        placeholder="📝 Note, e.g. paid for Mei and hubby too"
        aria-label="Note"
        className="w-full rounded-xl bg-card px-3 py-2 text-sm outline-none ring-1 ring-line placeholder:text-ink-faint focus:ring-accent"
      />
      <CategoryPicker value={category} onChange={setCategory} />
      {cards.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Card used">
          {[{ id: "none", name: "No card" }, ...cards].map((c) => (
            <button
              key={c.id}
              onClick={() => setCard(c.id)}
              aria-pressed={card === c.id}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition active:scale-95 ${
                card === c.id ? "bg-ink text-bg ring-ink" : "bg-card ring-line"
              }`}
            >
              {c.id === "none" ? "No card" : `💳 ${c.name}`}
            </button>
          ))}
        </div>
      )}
      {expense.recurring_id ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-soft">
          <RepeatIcon className="size-3.5 text-accent" />
          Part of a recurring expense. Change it in Settings → Budget and pots.
        </p>
      ) : (
        canRepeat && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Repeat this expense">
            <span className="flex w-full items-center gap-1 text-xs text-ink-soft">
              <RepeatIcon className="size-3.5 text-accent" />
              {fromBank ? "Mark as recurring" : "Repeat"}
            </span>
            {(["weekly", "monthly", "yearly"] as const).map((c) => (
              <button
                key={c}
                onClick={() => {
                  onDone();
                  void repeat(expense, c);
                }}
                className="rounded-full bg-card px-3 py-1.5 text-xs font-bold capitalize ring-1 ring-line transition active:scale-95"
              >
                {c}
              </button>
            ))}
          </div>
        )
      )}
      {trips.length > 0 && (
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Trip">
          {[{ id: null, label: "Everyday" }, ...trips.map((t) => ({ id: t.id as string | null, label: `${t.emoji} ${t.name}` }))].map((o) => (
            <button
              key={o.id ?? "everyday"}
              onClick={() => setTrip(o.id)}
              aria-pressed={trip === o.id}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition active:scale-95 ${
                trip === o.id ? "bg-ink text-bg ring-ink" : "bg-card ring-line"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      <DayPicker
        value={day}
        onChange={setDay}
        className="flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-sm ring-1 ring-line"
      >
        <span>📅</span>
        <span className="flex-1">{dayLabel(onDay(day).toISOString())}</span>
        <span className="text-ink-faint">Change</span>
      </DayPicker>
      <div className="flex gap-2 text-sm font-medium">
        <button onClick={onDelete} className="rounded-xl px-3 py-2 text-danger">
          Delete
        </button>
        <span className="flex-1" />
        <button onClick={onDone} className="rounded-xl px-3 py-2 text-ink-soft">
          Cancel
        </button>
        <button
          onClick={() => {
            const n = Number(amount);
            const moved = day !== dateValue(new Date(expense.spent_at));
            onSave({
              item: item.trim() || expense.item,
              amount: Number.isFinite(n) && n >= 0 ? n : expense.amount,
              category,
              note: note.trim() || null,
              ...(card !== initialCard ? { card } : {}),
              ...(trip !== (expense.trip_id ?? null) ? { trip_id: trip } : {}),
              // Same time of day, new date
              ...(moved ? { spent_at: onDay(day, new Date(expense.spent_at)).toISOString() } : {}),
            });
          }}
          className="rounded-xl bg-accent px-4 py-2 text-on-accent"
        >
          Save
        </button>
      </div>
    </li>
  );
}
