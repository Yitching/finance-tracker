import { useState } from "react";
import { categoryChip, DEFAULT_COLOURS, PALETTE, type PaletteColour } from "../lib/categoryStyle";
import { guessEmoji, newCategory, existingCategory, MAX_NAME, oneEmoji, type CustomCategory } from "../lib/customCategories";
import { CATEGORIES, CATEGORY_EMOJI } from "../lib/types";

/**
 * Settings → Categories: tap one to pick its colour; your own can also change emoji or be
 * removed. It applies everywhere at once and saves straight away.
 */
export function CategoryColours({
  colours,
  onChange,
  custom,
  onCustomChange,
  usedByPots,
}: {
  colours: Record<string, PaletteColour>;
  onChange: (next: Record<string, PaletteColour>) => Promise<void>;
  custom: CustomCategory[];
  onCustomChange: (next: CustomCategory[]) => Promise<void>;
  usedByPots: string[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const changed = Object.keys(colours).length > 0;

  function save(next: Record<string, PaletteColour>) {
    setError(null);
    onChange(next).catch(() => setError("Saved on this phone, but couldn't sync it."));
  }

  function saveCustom(next: CustomCategory[]) {
    setError(null);
    onCustomChange(next).catch(() => setError("Saved on this phone, but couldn't sync it."));
  }
  const edit = (category: string, patch: Partial<CustomCategory>) =>
    saveCustom(custom.map((c) => (c.name === category ? { ...c, ...patch } : c)));

  function add() {
    const text = name.trim();
    if (!text) return;
    if (existingCategory(text)) return setError(`You already have ${existingCategory(text)}.`);
    saveCustom([...custom, newCategory(text, guessEmoji(text))]);
    setName("");
  }

  function pick(category: string, colour: PaletteColour) {
    if (custom.some((c) => c.name === category)) return edit(category, { colour });
    const next = { ...colours };
    // Only store changes, so a future default tweak still reaches untouched categories.
    if (colour === DEFAULT_COLOURS[category]) delete next[category];
    else next[category] = colour;
    save(next);
  }

  return (
    <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">🏷️ Categories</h2>
        {changed && (
          <button onClick={() => save({})} className="shrink-0 text-sm font-bold text-accent">
            Reset colours
          </button>
        )}
      </div>
      <p className="text-sm text-ink-soft">
        Tap a category to change how it looks everywhere. Add your own for anything else you want to track.
      </p>
      <ul className="divide-y divide-line">
        {[...CATEGORIES, ...custom.map((c) => c.name)].map((category) => {
          const mine = custom.find((c) => c.name === category);
          const current = mine?.colour ?? colours[category] ?? DEFAULT_COLOURS[category];
          const isOpen = open === category;
          return (
            <li key={category} className="py-2">
              <button
                onClick={() => setOpen(isOpen ? null : category)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-3 text-left"
              >
                <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-lg ${categoryChip(category)}`}>
                  {CATEGORY_EMOJI[category]}
                </span>
                <span className="min-w-0 flex-1 font-medium">{category}</span>
                <span className="text-xs text-ink-faint capitalize">{current}</span>
                <span
                  className="size-5 shrink-0 rounded-full ring-2 ring-card"
                  style={{ background: `var(--pal-${current}-bar)` }}
                  aria-hidden
                />
              </button>
              {isOpen && (
                <div className="animate-fade-up mt-2.5 flex flex-wrap gap-2 pl-12" role="radiogroup" aria-label={`${category} colour`}>
                  {PALETTE.map((colour) => (
                    <button
                      key={colour}
                      role="radio"
                      aria-checked={colour === current}
                      aria-label={colour}
                      title={colour}
                      onClick={() => pick(category, colour)}
                      className={`size-8 rounded-full transition active:scale-90 ${
                        colour === current ? "ring-2 ring-ink ring-offset-2 ring-offset-card" : ""
                      }`}
                      style={{ background: `var(--pal-${colour}-bar)` }}
                    />
                  ))}
                  {mine && (
                    <div className="mt-1 flex w-full flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                      <label className="flex items-center gap-2 text-ink-soft">
                        Emoji
                        <input
                          value={mine.emoji}
                          onChange={(e) => {
                            const typed = oneEmoji(e.target.value);
                            if (typed) edit(category, { emoji: typed });
                          }}
                          aria-label={`Emoji for ${category}`}
                          className="w-14 rounded-xl bg-bg px-2 py-1.5 text-center text-lg outline-none ring-1 ring-line focus:ring-accent"
                        />
                      </label>
                      {usedByPots.includes(category) ? (
                        <span className="text-ink-soft">A pot uses this, so it can't be removed.</span>
                      ) : (
                        <button
                          onClick={() => {
                            if (window.confirm(`Remove "${category}"? Expenses already labelled with it keep the label.`)) {
                              saveCustom(custom.filter((c) => c.name !== category));
                            }
                          }}
                          className="font-medium text-danger"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="flex gap-2"
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_NAME}
          placeholder="New category, e.g. Pets"
          aria-label="New category name"
          className="min-w-0 flex-1 rounded-xl bg-bg px-3 py-2.5 text-sm outline-none ring-1 ring-line focus:ring-accent"
        />
        <button disabled={!name.trim()} className="rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-40">
          Add
        </button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}
