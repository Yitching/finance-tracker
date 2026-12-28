import { createContext, useCallback, useEffect, useState } from "react";
import { CATEGORY_BAR, CATEGORY_CHIP, PALETTE, type PaletteColour } from "./categoryStyle";
import { isNewerHere, saveSetting } from "./saveSetting";
import { supabase } from "./supabase";
import { CATEGORIES, CATEGORY_EMOJI } from "./types";

/**
 * Categories you made yourself, e.g. 🎁 Christmas gifts. Expenses and pots refer to a category
 * by its name, so these work everywhere the built-in ones do. The AI is given them too.
 */
export type CustomCategory = { name: string; emoji: string; colour: PaletteColour };

export const MAX_NAME = 30;

// Literal classes, so Tailwind picks them up.
const CHIP: Record<PaletteColour, string> = {
  amber: "bg-(--pal-amber-chip) on-pastel",
  orange: "bg-(--pal-orange-chip) on-pastel",
  rose: "bg-(--pal-rose-chip) on-pastel",
  pink: "bg-(--pal-pink-chip) on-pastel",
  purple: "bg-(--pal-purple-chip) on-pastel",
  violet: "bg-(--pal-violet-chip) on-pastel",
  sky: "bg-(--pal-sky-chip) on-pastel",
  teal: "bg-(--pal-teal-chip) on-pastel",
  emerald: "bg-(--pal-emerald-chip) on-pastel",
  lime: "bg-(--pal-lime-chip) on-pastel",
  stone: "bg-(--pal-stone-chip) on-pastel",
};
const BAR: Record<PaletteColour, string> = {
  amber: "bg-(--pal-amber-bar)",
  orange: "bg-(--pal-orange-bar)",
  rose: "bg-(--pal-rose-bar)",
  pink: "bg-(--pal-pink-bar)",
  purple: "bg-(--pal-purple-bar)",
  violet: "bg-(--pal-violet-bar)",
  sky: "bg-(--pal-sky-bar)",
  teal: "bg-(--pal-teal-bar)",
  emerald: "bg-(--pal-emerald-bar)",
  lime: "bg-(--pal-lime-bar)",
  stone: "bg-(--pal-stone-bar)",
};

const KEY = "lazy-ledger.custom-categories";

const isCustom = (v: unknown): v is CustomCategory => {
  const c = v as Record<string, unknown> | null;
  return (
    !!c &&
    typeof c.name === "string" &&
    !!c.name.trim() &&
    c.name.length <= MAX_NAME &&
    typeof c.emoji === "string" &&
    !!c.emoji &&
    PALETTE.includes(c.colour as PaletteColour) &&
    !(CATEGORIES as readonly string[]).includes(c.name)
  );
};

let current: CustomCategory[] = [];

/** Make every screen's emoji and colour lookups know these. Call before rendering with a new list. */
function apply(next: CustomCategory[]) {
  for (const { name } of current) {
    delete CATEGORY_EMOJI[name];
    delete CATEGORY_CHIP[name];
    delete CATEGORY_BAR[name];
  }
  for (const c of next) {
    CATEGORY_EMOJI[c.name] = c.emoji;
    CATEGORY_CHIP[c.name] = CHIP[c.colour];
    CATEGORY_BAR[c.name] = BAR[c.colour];
  }
  current = next;
}

/** Every category to choose from: built-in, then yours. */
export const allCategories = (): string[] => [...CATEGORIES, ...current.map((c) => c.name)];

/** The category already called this, whatever its capitals. */
export const existingCategory = (name: string) =>
  allCategories().find((c) => c.toLowerCase() === name.trim().toLowerCase()) ?? null;

/** A colour your other categories don't use yet. */
export function suggestColour(): PaletteColour {
  const order: PaletteColour[] = ["rose", "teal", "purple", ...PALETTE];
  return order.find((c) => !current.some((x) => x.colour === c)) ?? order[current.length % order.length];
}

export const newCategory = (name: string, emoji: string, colour: PaletteColour): CustomCategory => ({
  name: name.trim().slice(0, MAX_NAME),
  emoji,
  colour,
});

const GUESSES: [RegExp, string][] = [
  [/christmas|xmas|gift|present/i, "🎁"],
  [/birthday|party/i, "🎂"],
  [/wedding|ang ?bao|red packet|cny|new year/i, "🧧"],
  [/pet|dog|cat\b/i, "🐾"],
  [/baby|kid|child/i, "🍼"],
  [/school|course|study|book/i, "📚"],
  [/gym|sport|fitness|run/i, "🏋️"],
  [/coffee|kopi|cafe|bubble tea/i, "☕"],
  [/hair|beauty|skin|nail|makeup/i, "💅"],
  [/cloth|fashion|shoe/i, "👗"],
  [/home|furniture|reno/i, "🏠"],
  [/car|petrol|parking/i, "🚗"],
  [/travel|holiday|flight/i, "✈️"],
  [/game|gaming/i, "🎮"],
  [/famil|parent|mum|dad/i, "👨‍👩‍👧"],
  [/charity|donat/i, "💝"],
];
export const guessEmoji = (name: string) => GUESSES.find(([re]) => re.test(name))?.[1] ?? "🏷️";

export const EMOJIS = [
  "🎁", "🎄", "🎂", "🧧", "💍", "🎉",
  "☕", "🧋", "🍜", "🍰", "🍻", "🍎",
  "👗", "👟", "💅", "💄", "💇", "👜",
  "🐾", "🍼", "👨‍👩‍👧", "❤️", "💝", "🙏",
  "📚", "🎓", "💻", "📱", "🎮", "🎬",
  "🎵", "🎨", "📷", "🏋️", "⚽", "🧘",
  "🏠", "🛋️", "🧹", "🌱", "🔧", "💡",
  "🚗", "🚲", "⛽", "✈️", "🏖️", "🎿",
  "🧳", "💊", "🦷", "💼", "💰", "📈",
  "🛡️", "🎟️", "🏷️",
];

/** Just the first emoji of what was typed (one emoji can be several characters long). */
export function oneEmoji(text: string) {
  const parts = [...new Intl.Segmenter().segment(text.trim())].map((s) => s.segment);
  return parts.filter((p) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(p)).at(-1) ?? "";
}

function cached(): CustomCategory[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter(isCustom) : [];
  } catch {
    return [];
  }
}
function cache(list: CustomCategory[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private mode: the database copy still works.
  }
}

/** Your own categories, synced via user_settings. */
export function useCustomCategories() {
  const [list, setList] = useState<CustomCategory[]>(() => {
    const saved = cached();
    apply(saved);
    return saved;
  });

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("custom_categories")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("custom_categories") || !Array.isArray(data?.custom_categories)) return;
        const next = data.custom_categories.filter(isCustom);
        apply(next);
        setList(next);
        cache(next);
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: CustomCategory[]) => {
    apply(next);
    setList(next);
    cache(next);
    await saveSetting("custom_categories", next);
  }, []);

  return [list, save] as const;
}

/** Make a category from any picker. Returns its name (or the existing one's). */
export const AddCategoryContext = createContext<((name: string, emoji: string, colour: PaletteColour) => string) | null>(null);
