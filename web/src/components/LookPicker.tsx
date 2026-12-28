import { PALETTE, type PaletteColour } from "../lib/categoryStyle";
import { EMOJIS, oneEmoji } from "../lib/customCategories";

/** An emoji on its colour, as it will look in lists. */
export function LookTile({ emoji, colour }: { emoji: string; colour: PaletteColour }) {
  return (
    <span
      aria-hidden
      className="on-pastel grid size-10 shrink-0 place-items-center rounded-xl text-xl"
      style={{ background: `var(--pal-${colour}-chip)` }}
    >
      {emoji}
    </span>
  );
}

/** Three rows of emojis that scroll sideways, and a box for any other emoji. */
export function EmojiPicker({ value, onChange, label = "Icon" }: { value: string; onChange: (emoji: string) => void; label?: string }) {
  // The current one leads when it isn't in the list, so there's always one marked.
  const options = EMOJIS.includes(value) ? EMOJIS : [value, ...EMOJIS];
  return (
    <div className="space-y-2">
      <div className="no-scrollbar grid grid-flow-col grid-rows-3 justify-start gap-1 overflow-x-auto p-0.5" role="radiogroup" aria-label={label}>
        {options.map((e) => (
          <button
            key={e}
            type="button"
            role="radio"
            aria-checked={e === value}
            aria-label={e}
            onClick={() => onChange(e)}
            className={`grid size-10 place-items-center rounded-xl text-xl transition active:scale-90 ${e === value ? "bg-card ring-2 ring-accent" : ""}`}
          >
            {e}
          </button>
        ))}
      </div>
      <input
        value=""
        onChange={(e) => {
          const typed = oneEmoji(e.target.value);
          if (typed) onChange(typed);
        }}
        placeholder="Or type any emoji from your keyboard"
        aria-label={`${label}: type any emoji`}
        className="w-full min-w-0 rounded-xl bg-card px-3 py-2 text-sm outline-none ring-1 ring-line focus:ring-accent"
      />
    </div>
  );
}

export function ColourPicker({ value, onChange, label = "Colour" }: { value: PaletteColour; onChange: (c: PaletteColour) => void; label?: string }) {
  return (
    <div className="flex flex-wrap gap-2 p-1" role="radiogroup" aria-label={label}>
      {PALETTE.map((colour) => (
        <button
          key={colour}
          type="button"
          role="radio"
          aria-checked={colour === value}
          aria-label={colour}
          title={colour}
          onClick={() => onChange(colour)}
          className={`size-8 rounded-full transition active:scale-90 ${colour === value ? "ring-2 ring-ink ring-offset-2 ring-offset-card" : ""}`}
          style={{ background: `var(--pal-${colour}-bar)` }}
        />
      ))}
    </div>
  );
}

/** Icon and colour for a category you're making. */
export function LookPicker({
  emoji,
  colour,
  onEmoji,
  onColour,
}: {
  emoji: string;
  colour: PaletteColour;
  onEmoji: (e: string) => void;
  onColour: (c: PaletteColour) => void;
}) {
  return (
    <>
      <p className="text-sm text-ink-soft">Icon</p>
      <EmojiPicker value={emoji} onChange={onEmoji} />
      <p className="text-sm text-ink-soft">Colour</p>
      <ColourPicker value={colour} onChange={onColour} />
    </>
  );
}
