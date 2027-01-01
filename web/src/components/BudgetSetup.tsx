import { useState } from "react";

/**
 * Shown where Safe to spend goes until you've set a monthly budget, so nobody starts with a
 * number they didn't choose. Pots, pace and today's share all work from it.
 */
export function BudgetSetup({ onSave }: { onSave: (amount: number) => void }) {
  const [text, setText] = useState("");
  const amount = Math.round(Number(text.replace(/[,\s]/g, "")) * 100) / 100;
  const ok = Number.isFinite(amount) && amount > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave(amount);
      }}
      className="bg-pop-gradient animate-fade-up rounded-3xl p-4 text-on-pop shadow-lg shadow-pink-200/60 dark:shadow-none"
    >
      <h2 className="font-display text-2xl font-extrabold text-balance">What's your budget for a month?</h2>
      <p className="mt-1 text-sm">Include bills like rent and your phone. You'll then see what's safe to spend each day.</p>
      <div className="mt-3 flex gap-2">
        <label className="flex min-w-0 flex-1 items-center rounded-2xl bg-pop-chip px-4 text-xl font-bold text-pop-chip-ink">
          $
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            aria-label="Monthly budget"
            className="h-12 w-full min-w-0 bg-transparent pl-1 tabular-nums outline-none placeholder:font-semibold placeholder:text-pop-chip-ink/70"
          />
        </label>
        <button
          disabled={!ok}
          className="h-12 shrink-0 rounded-2xl bg-pop-chip px-5 font-bold text-pop-chip-ink transition active:scale-95 disabled:opacity-70"
        >
          Set budget
        </button>
      </div>
      <p className="mt-2 text-xs">You can change it any time, for one month or all of them.</p>
    </form>
  );
}
