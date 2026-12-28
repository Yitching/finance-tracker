import { useContext, useState } from "react";
import { AddCategoryContext, allCategories, existingCategory, guessEmoji, MAX_NAME, suggestColour } from "../lib/customCategories";
import type { PaletteColour } from "../lib/categoryStyle";
import { LookPicker, LookTile } from "./LookPicker";
import { CATEGORY_EMOJI } from "../lib/types";

/** Horizontally scrolling category pills, ending in "+ New". `bleed` matches the parent's horizontal padding. */
export function CategoryPicker({
  value,
  onChange,
  bleed = "-mx-4 px-4",
}: {
  value: string;
  onChange: (c: string) => void;
  bleed?: string;
}) {
  const add = useContext(AddCategoryContext);
  const [name, setName] = useState<string | null>(null);
  // null until you pick one: the suggestion follows the name.
  const [emoji, setEmoji] = useState<string | null>(null);
  const [colour, setColour] = useState<PaletteColour | null>(null);
  const face = emoji ?? guessEmoji(name ?? "");
  const shade = colour ?? suggestColour();
  const have = existingCategory(name ?? "");
  // Keep showing an expense's category even if you've since removed it from the list.
  const options = allCategories();
  if (value && !options.includes(value)) options.push(value);

  function close(next: string | null) {
    setName(next);
    setEmoji(null);
    setColour(null);
  }

  function create() {
    if (!add || !name?.trim()) return;
    onChange(add(name, face, shade));
    close(null);
  }

  return (
    <div className="space-y-2">
      <div className={`no-scrollbar flex gap-1.5 overflow-x-auto ${bleed}`}>
        {options.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-pressed={c === value}
            className={`shrink-0 rounded-full px-3 py-1 text-sm ${
              c === value ? "bg-accent text-on-accent" : "bg-card ring-1 ring-line"
            }`}
          >
            {CATEGORY_EMOJI[c] ?? "📦"} {c}
          </button>
        ))}
        {add && (
          <button
            type="button"
            onClick={() => close(name === null ? "" : null)}
            aria-expanded={name !== null}
            className="shrink-0 rounded-full px-3 py-1 text-sm font-bold text-accent ring-1 ring-line"
          >
            + New category
          </button>
        )}
      </div>
      {name !== null && (
        <div className="animate-fade-up space-y-2 rounded-2xl p-3 ring-1 ring-line">
        <div className="flex items-center gap-2">
          <LookTile emoji={face} colour={shade} />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              create();
            }}
            maxLength={MAX_NAME}
            placeholder="e.g. Christmas gifts"
            aria-label="New category name"
            autoFocus
            className="min-w-0 flex-1 rounded-xl bg-card px-3 py-2 text-sm outline-none ring-1 ring-line focus:ring-accent"
          />
          <button
            type="button"
            onClick={create}
            disabled={!name.trim()}
            className="rounded-xl px-3 py-2 text-sm font-bold text-accent disabled:opacity-40"
          >
            Add
          </button>
        </div>
          {have ? (
            <p className="text-sm text-ink-soft">You already have {have}, so this will use it.</p>
          ) : (
            <LookPicker emoji={face} colour={shade} onEmoji={setEmoji} onColour={setColour} />
          )}
        </div>
      )}
    </div>
  );
}
