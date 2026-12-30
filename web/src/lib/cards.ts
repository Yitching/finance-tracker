import { createContext, useCallback, useEffect, useState } from "react";
import { isNewerHere, saveSetting } from "./saveSetting";
import { fullAmount, othersPart } from "./splits";
import { supabase } from "./supabase";
import { CATEGORIES, type Expense } from "./types";

/**
 * Card rewards: which card to use for what, and what each card has earned this period.
 *
 * A card earns `bonusRate` on its bonus categories, up to `bonusCap` of spend a period,
 * and `baseRate` on everything else. Some cards only pay the bonus once you've spent
 * `minSpend` on them in the period. Cashback rates are percentages; miles rates are
 * miles per dollar (mpd), valued at `mileValue` cents a mile so the two compare.
 *
 * Caps and minimums follow the app's period (calendar month, or your statement cycle
 * if you set one), which is close to, but not always exactly, each bank's own month.
 */

export type CardUnit = "cashback" | "miles";

export type Card = {
  id: string;
  name: string;
  /** Last four digits, used to match bank alerts to the card. "" if unknown. */
  last4: string;
  unit: CardUnit;
  /** % cashback, or miles per dollar. */
  baseRate: number;
  bonusRate: number;
  bonusCategories: string[];
  /** Spend per period that earns the bonus rate; null = no cap. */
  bonusCap: number | null;
  /** Spend per period needed before the bonus pays; null = none. */
  minSpend: number | null;
};

export type CardSettings = { cards: Card[]; mileValue: number };

export const DEFAULT_MILE_VALUE = 1.5;
const EMPTY: CardSettings = { cards: [], mileValue: DEFAULT_MILE_VALUE };

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const capOrNull = (v: unknown) => v === null || (num(v) && (v as number) > 0);

/** Every built-in category earns the bonus, so your own ones do too. */
export const bonusOnAll = (card: Pick<Card, "bonusCategories">) => CATEGORIES.every((c) => card.bonusCategories.includes(c));
const bonusOn = (card: Card, category: string) => card.bonusCategories.includes(category) || bonusOnAll(card);

export function isCard(value: unknown): value is Card {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    !!c.id &&
    typeof c.name === "string" &&
    !!c.name.trim() &&
    typeof c.last4 === "string" &&
    (c.last4 === "" || /^\d{4}$/.test(c.last4)) &&
    (c.unit === "cashback" || c.unit === "miles") &&
    num(c.baseRate) &&
    num(c.bonusRate) &&
    Array.isArray(c.bonusCategories) &&
    c.bonusCategories.every((x) => typeof x === "string") &&
    capOrNull(c.bonusCap) &&
    capOrNull(c.minSpend)
  );
}

function sanitize(value: unknown): CardSettings | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.cards)) return null;
  const mileValue = num(v.mileValue) && (v.mileValue as number) > 0 ? (v.mileValue as number) : DEFAULT_MILE_VALUE;
  return { cards: v.cards.filter(isCard), mileValue };
}

const KEY = "lazy-ledger.card-rewards";

function cached(): CardSettings | null {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return null;
  }
}

function cache(s: CardSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode: the database copy still works.
  }
}

/** Your cards and the value of a mile, synced via user_settings. */
export function useCardSettings() {
  const [settings, setSettings] = useState<CardSettings>(() => cached() ?? EMPTY);

  useEffect(() => {
    let alive = true;
    void supabase
      .from("user_settings")
      .select("card_rewards")
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error || isNewerHere("card_rewards")) return; // e.g. migration not pushed yet: keep the cached value
        const next = sanitize(data?.card_rewards);
        if (!next) return;
        setSettings(next);
        cache(next);
      });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: CardSettings) => {
    const clean = { cards: next.cards.filter(isCard), mileValue: next.mileValue };
    setSettings(clean);
    cache(clean);
    await saveSetting("card_rewards", clean);
  }, []);

  return [settings, save] as const;
}

/** Your cards, for the card picker when editing an expense. */
export const CardsContext = createContext<Card[]>([]);

const PAY_KEY = "lazy-ledger.pay-card";

/**
 * What you're paying with, for new entries: a card id, "none" (cash, PayNow), or null for not said.
 * It stays until you change it, on this phone. A card you've since deleted counts as not said.
 */
export function usePayCard(cards: Card[]) {
  const [chosen, setChosen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(PAY_KEY);
    } catch {
      return null;
    }
  });
  const choose = useCallback((next: string | null) => {
    setChosen(next);
    try {
      if (next) localStorage.setItem(PAY_KEY, next);
      else localStorage.removeItem(PAY_KEY);
    } catch {
      // Private mode: the choice lasts until the app closes.
    }
  }, []);
  const valid = cards.length > 0 && (chosen === "none" || cards.some((c) => c.id === chosen));
  return [valid ? chosen : null, choose] as const;
}

/** "ending 1234", "ending in 1234", "**1234", "xx1234", "Card 1234", "card no. -1234". */
function alertMentions(text: string, last4: string) {
  return new RegExp(`(?:ending(?:\\s+(?:in|with))?|[*x•.]{2,}|card(?:\\s+no\\.?)?)[\\s:#-]*${last4}(?!\\d)`, "i").test(
    text,
  );
}

/** The card that paid: the one you picked, or the one whose last four digits the bank alert names. */
export function cardFor(e: Expense, cards: Card[]): Card | null {
  if (e.card) return cards.find((c) => c.id === e.card) ?? null;
  const text = `${e.raw_input ?? ""} ${e.merchant ?? ""}`;
  if (!text.trim()) return null;
  return cards.find((c) => c.last4 && alertMentions(text, c.last4)) ?? null;
}

export type CardProgress = {
  card: Card;
  spend: number;
  charges: number;
  /** Spend in bonus categories that earned (or will earn, once unlocked) the bonus rate. */
  bonusSpend: number;
  /** Bonus spend left this period; null = no cap. */
  bonusRoom: number | null;
  unlocked: boolean;
  /** How much of `spend` was for people you split with. */
  forOthers: number;
  /** Spend still needed to unlock the bonus. */
  toUnlock: number;
  /** Miles or cashback dollars earned so far. */
  earned: number;
  /** Earned, in dollars. */
  value: number;
  /** What unlocking the minimum would add, in dollars. */
  lockedValue: number;
};

/** Cashback dollars per $1, or miles per $1 converted at `mileValue` cents: both as dollars per dollar. */
export const valuePerDollar = (card: Card, rate: number, mileValue: number) =>
  card.unit === "cashback" ? rate / 100 : (rate * mileValue) / 100;

export function cardProgress(card: Card, rows: Expense[], mileValue: number): CardProgress {
  const spend = rows.reduce((s, e) => s + fullAmount(e), 0);
  const inBonus = rows.filter((e) => bonusOn(card, e.category)).reduce((s, e) => s + fullAmount(e), 0);
  const bonusSpend = card.bonusCap === null ? inBonus : Math.min(inBonus, card.bonusCap);
  const unlocked = !card.minSpend || spend >= card.minSpend;
  const earnedAt = (bonusPays: boolean) => {
    const atBonus = bonusPays ? bonusSpend : 0;
    const units = card.unit === "cashback" ? 0.01 : 1;
    return (atBonus * card.bonusRate + (spend - atBonus) * card.baseRate) * units;
  };
  const earned = earnedAt(unlocked);
  const toValue = (units: number) => (card.unit === "cashback" ? units : (units * mileValue) / 100);
  return {
    card,
    spend,
    charges: rows.length,
    forOthers: rows.reduce((s, e) => s + othersPart(e.split), 0),
    bonusSpend,
    bonusRoom: card.bonusCap === null ? null : Math.max(0, card.bonusCap - inBonus),
    unlocked,
    toUnlock: unlocked ? 0 : (card.minSpend ?? 0) - spend,
    earned,
    value: toValue(earned),
    lockedValue: unlocked ? 0 : toValue(earnedAt(true) - earned),
  };
}

export type CardPick = {
  card: Card;
  /** Value of the next dollar on this card, as a percentage. */
  pct: number;
  rateLabel: string;
  onBonus: boolean;
};

export const rateText = (card: Card, rate: number) =>
  card.unit === "cashback" ? `${+rate.toFixed(2)}% cashback` : `${+rate.toFixed(2)} mpd`;

/**
 * Cards ranked by what the next dollar in `category` earns, best first. A bonus that still
 * needs its minimum spend doesn't count, unless `onceUnlocked` asks what you'd earn after
 * reaching every minimum.
 */
export function rankCards(
  category: string,
  progress: CardProgress[],
  mileValue: number,
  onceUnlocked = false,
): CardPick[] {
  return progress
    .map(({ card, bonusRoom, unlocked }) => {
      const bonusCategory = bonusOn(card, category) && card.bonusRate > card.baseRate;
      const capHit = bonusCategory && bonusRoom !== null && bonusRoom <= 0;
      const onBonus = bonusCategory && !capHit && (unlocked || onceUnlocked);
      const rate = onBonus ? card.bonusRate : card.baseRate;
      return { card, pct: valuePerDollar(card, rate, mileValue) * 100, rateLabel: rateText(card, rate), onBonus };
    })
    .sort((a, b) => b.pct - a.pct);
}

export type CardGroup = { pick: CardPick; categories: string[] };

/** Categories grouped by the card (and rate) that's best for them, biggest group first. */
export function bestCards(categories: readonly string[], progress: CardProgress[], mileValue: number, onceUnlocked = false) {
  const groups = new Map<string, CardGroup>();
  for (const category of categories) {
    const [pick] = rankCards(category, progress, mileValue, onceUnlocked);
    if (!pick) continue;
    const key = `${pick.card.id}:${pick.pct}`;
    const group = groups.get(key);
    if (group) group.categories.push(category);
    else groups.set(key, { pick, categories: [category] });
  }
  return [...groups.values()].sort((a, b) => b.categories.length - a.categories.length);
}

/** Charges with no card, leaving out the ones you've marked "No card" (cash, PayNow). */
export const needsCard = (e: Expense, cards: Card[]) => e.card !== "none" && cardFor(e, cards) === null;
