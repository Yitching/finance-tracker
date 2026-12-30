import { useCallback, useEffect, useState } from "react";
import { isNewerHere, saveSetting } from "./saveSetting";
import { supabase } from "./supabase";

/**
 * Home screen layout: the order of Home's sections, and which are hidden.
 * Settings → Home layout edits it; it syncs via user_settings so every phone matches.
 * The Inbox banner isn't listed: it stays pinned at the top whenever charges need checking.
 */

export const HOME_SECTIONS = [
  { id: "safe", label: "Safe to spend", emoji: "💸" },
  { id: "pots", label: "Pots", emoji: "🫙" },
  { id: "recent", label: "Recent expenses", emoji: "🧾" },
  { id: "insights", label: "Insights", emoji: "✨" },
] as const;

export type HomeSectionId = (typeof HOME_SECTIONS)[number]["id"];
export type HomeLayout = { order: HomeSectionId[]; hidden: HomeSectionId[] };

const IDS = HOME_SECTIONS.map((s) => s.id) as HomeSectionId[];
export const DEFAULT_LAYOUT: HomeLayout = { order: IDS, hidden: [] };
const isId = (v: unknown): v is HomeSectionId => IDS.includes(v as HomeSectionId);

/** Keep known sections only, no repeats; sections added in a later version go at the end. */
function clean(value: unknown): HomeLayout | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { order?: unknown; hidden?: unknown };
  if (!Array.isArray(v.order)) return null;
  let order = [...new Set(v.order.filter(isId))];
  // Saved before Home got shorter (it still lists the usuals), and never rearranged: use the new order.
  if (v.order.includes("chips") && order.join() === "safe,pots,insights,recent") order = [...IDS];
  for (const id of IDS) if (!order.includes(id)) order.push(id);
  const hidden = Array.isArray(v.hidden) ? [...new Set(v.hidden.filter(isId))] : [];
  return { order, hidden };
}

const KEY = "lazy-ledger.home-layout";

function cached(): HomeLayout {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? "null")) ?? DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function cache(layout: HomeLayout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // Private mode: the database copy still works.
  }
}

/** Your Home layout, synced via user_settings. */
export function useHomeLayout() {
  const [layout, setLayout] = useState<HomeLayout>(cached);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("home_layout")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("home_layout")) return; // e.g. migration not pushed yet: keep the cached value
        const next = clean(data?.home_layout);
        if (!next) return;
        setLayout(next);
        cache(next);
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: HomeLayout) => {
    setLayout(next);
    cache(next);
    await saveSetting("home_layout", next);
  }, []);

  return [layout, save] as const;
}

/** Move a section one place up (-1) or down (1). */
export function moveSection(layout: HomeLayout, id: HomeSectionId, by: -1 | 1): HomeLayout {
  const order = [...layout.order];
  const from = order.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= order.length) return layout;
  [order[from], order[to]] = [order[to], order[from]];
  return { ...layout, order };
}

/** Show a hidden section, or hide a shown one. */
export function toggleSection(layout: HomeLayout, id: HomeSectionId): HomeLayout {
  const hidden = layout.hidden.includes(id) ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id];
  return { ...layout, hidden };
}

export const sectionLabel = (id: HomeSectionId) => HOME_SECTIONS.find((s) => s.id === id)!;
