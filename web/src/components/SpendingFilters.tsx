import { useEffect, useRef, useState } from "react";
import { allCategories } from "../lib/customCategories";
import { CATEGORY_EMOJI } from "../lib/types";

export type Filters = {
  text: string;
  category: string;
  source: string;
  minAmount: string;
  maxAmount: string;
  from: string;
  to: string;
};

export const NO_FILTERS: Filters = { text: "", category: "", source: "", minAmount: "", maxAmount: "", from: "", to: "" };

const field = "w-full min-w-0 rounded-xl bg-bg px-3 py-2.5 text-sm outline-none ring-1 ring-line focus:ring-accent";

/** Spending's search panel, opened from the search icon: text and category first, the rest under "More filters". */
export function SpendingFilters({
  filters,
  onChange,
  sources,
  matches,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  sources: string[];
  /** Matching expenses in the period being viewed; null when nothing is filtered. */
  matches: number | null;
}) {
  const [more, setMore] = useState(false);
  const chips = useRef<HTMLDivElement>(null);
  // Opened on a category from Breakdown: bring its chip into view.
  useEffect(() => {
    const row = chips.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && chip) row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.clientWidth) / 2;
  }, []);
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  return (
    <section className="animate-fade-up space-y-3 rounded-3xl bg-card p-4" aria-label="Search and filter">
      <input
        value={filters.text}
        onChange={(e) => set({ text: e.target.value })}
        placeholder="Search expenses"
        aria-label="Search expenses"
        // Not when opened on a category from Breakdown: the keyboard would cover the list.
        autoFocus={!filters.category}
        className="w-full rounded-xl bg-bg px-3 py-2.5 outline-none ring-1 ring-line focus:ring-accent"
      />
      <div ref={chips} className="no-scrollbar -mx-4 -my-1 flex gap-1.5 overflow-x-auto px-4 py-1" role="group" aria-label="Filter by category">
        {["", ...allCategories()].map((c) => (
          <button
            key={c || "all"}
            onClick={() => set({ category: c })}
            aria-pressed={filters.category === c}
            className={`shrink-0 rounded-full px-3 py-2 text-sm font-semibold ring-1 transition active:scale-95 ${
              filters.category === c ? "bg-ink text-bg ring-ink" : "ring-line"
            }`}
          >
            {c ? `${CATEGORY_EMOJI[c] ?? "📦"} ${c}` : "All"}
          </button>
        ))}
      </div>
      {more && (
        <div className="animate-fade-up grid grid-cols-2 gap-2">
          <select value={filters.source} onChange={(e) => set({ source: e.target.value })} aria-label="Filter by source" className={`col-span-2 ${field}`}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={filters.minAmount} onChange={(e) => set({ minAmount: e.target.value })} placeholder="Min $" aria-label="Minimum amount" className={field} />
          <input type="number" min="0" step="0.01" inputMode="decimal" value={filters.maxAmount} onChange={(e) => set({ maxAmount: e.target.value })} placeholder="Max $" aria-label="Maximum amount" className={field} />
          <label className="min-w-0 text-xs text-ink-soft">
            From
            <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className={`mt-1 text-ink ${field}`} />
          </label>
          <label className="min-w-0 text-xs text-ink-soft">
            To
            <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className={`mt-1 text-ink ${field}`} />
          </label>
        </div>
      )}
      <div className="flex items-center gap-4 text-sm">
        <button onClick={() => setMore((m) => !m)} aria-expanded={more} className="py-1 font-bold text-accent">
          {more ? "Fewer filters" : "More filters"}
        </button>
        <span className="min-w-0 flex-1 text-right text-ink-soft" role="status">
          {matches !== null && `${matches} match${matches === 1 ? "" : "es"}`}
        </span>
        {matches !== null && (
          <button onClick={() => onChange(NO_FILTERS)} className="py-1 font-bold text-accent">
            Clear
          </button>
        )}
      </div>
    </section>
  );
}
