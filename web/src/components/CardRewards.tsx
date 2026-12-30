import { fullAmount } from "../lib/splits";
import { useMemo, useState } from "react";
import { dayLabel, money, moneyWhole } from "../lib/money";
import { periodTitle, type Period } from "../lib/period";
import {
  bestCards,
  cardFor,
  cardProgress,
  needsCard,
  rateText,
  type Card,
  type CardGroup,
  type CardProgress,
  type CardSettings,
  bonusOnAll,
} from "../lib/cards";
import { CATEGORIES, CATEGORY_EMOJI, type Expense } from "../lib/types";
import { Icon } from "./Icons";

const units = (n: number, unit: "cashback" | "miles") =>
  unit === "cashback" ? money(n) : `${Math.round(n).toLocaleString("en-SG")} miles`;

/** "food", "food and bills", "food, shopping and bills". */
const listed = (names: string[]) => {
  const n = names.map((x) => x.toLowerCase());
  return n.length < 2 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
};

/**
 * The one thing to do with your next purchase, and why. A minimum spend is only worth chasing
 * with money you'd spend anyway, so one that needs more than `room` (what's left of the budget;
 * null if there isn't one) is never suggested.
 */
function advice(now: CardGroup[], progress: CardProgress[], lastDay: string, room: number | null) {
  // The bonus closest to unlocking.
  const [nearest] = progress.filter((p) => !p.unlocked).sort((a, b) => a.toUnlock - b.toUnlock);
  const closest = nearest && (room === null || nearest.toUnlock <= room) ? nearest : undefined;
  const earning = now.filter((g) => g.pick.onBonus);
  const unlock = closest && `${closest.card.name} needs ${moneyWhole(Math.ceil(closest.toUnlock))} more by ${lastDay} to unlock its bonus.`;

  if (!earning.length && closest) {
    return {
      title: `Put your next purchases on ${closest.card.name}`,
      why: `${progress.length > 1 ? "No bonus is unlocked yet, and this one is closest. " : ""}It needs ${moneyWhole(Math.ceil(closest.toUnlock))} more by ${lastDay} to earn ${rateText(closest.card, closest.card.bonusRate)}. Use it for things you'd buy anyway.`,
    };
  }
  // Lead with the best rate; the biggest other group is "the rest".
  const [top, next] = [...(earning.length ? earning : now)].sort((a, b) => b.pick.pct - a.pick.pct);
  const all = top.categories.length === CATEGORIES.length;
  const rest = next && top.categories.length + next.categories.length === CATEGORIES.length;
  return {
    title: `Use ${top.pick.card.name} for ${all ? "everything" : listed(top.categories)}${rest ? `, ${next.pick.card.name} for the rest` : ""}`,
    why: [
      `${top.pick.card.name} earns ${top.pick.rateLabel}${all ? "" : " there"} now${rest ? `, and ${next.pick.card.name} earns ${next.pick.rateLabel}` : ""}.`,
      unlock,
      nearest &&
        !closest &&
        `Don't spend extra to unlock ${earning.length ? "another" : "a"} bonus: ${nearest.card.name} still needs ${moneyWhole(Math.ceil(nearest.toUnlock))}, and ${room ? `you have ${moneyWhole(Math.floor(room))} left in your budget` : "your budget is used up"}.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/**
 * Card rewards: what to put your next purchase on, what each card earns now and once its
 * minimum is met, and charges that still need a card.
 */
export function CardRewards({
  settings,
  expenses,
  period,
  statementDay,
  room,
  onManage,
  onAssign,
}: {
  settings: CardSettings;
  /** Confirmed expenses in the current period. */
  expenses: Expense[];
  period: Period;
  statementDay: number | null;
  /** What's left of this period's budget; null if you haven't set one. */
  room: number | null;
  onManage: () => void;
  /** Set which card paid for a charge ("none" for cash or PayNow). */
  onAssign: (id: string, card: string) => void;
}) {
  const { cards, mileValue } = settings;
  const [showLater, setShowLater] = useState(false);
  const { progress, untagged } = useMemo(() => {
    const rows = new Map(cards.map((c) => [c.id, [] as Expense[]]));
    for (const e of expenses) {
      const card = cardFor(e, cards);
      if (card) rows.get(card.id)!.push(e);
    }
    return {
      progress: cards.map((c) => cardProgress(c, rows.get(c.id)!, mileValue)),
      untagged: expenses.filter((e) => needsCard(e, cards)),
    };
  }, [cards, expenses, mileValue]);

  if (!cards.length) {
    return (
      <section className="animate-fade-up rounded-3xl bg-card p-6 text-center">
        <div className="text-5xl">💳</div>
        <h2 className="mt-3 text-lg font-extrabold">Which card should I use?</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Add your credit cards with their cashback or miles rates, bonus categories and monthly caps. Lazy Ledger then
          tells you the best card for each kind of spending, and tracks what each card has earned.
        </p>
        <button
          onClick={onManage}
          className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-on-accent transition active:scale-95"
        >
          Add your cards
        </button>
      </section>
    );
  }

  const lastDay = new Date(period.to.getTime() - 1).toLocaleDateString("en-SG", { day: "numeric", month: "short" });
  const now = bestCards(CATEGORIES, progress, mileValue);
  const later = bestCards(CATEGORIES, progress, mileValue, true);
  const locked = progress.some((p) => !p.unlocked);
  const { title, why } = advice(now, progress, lastDay, room);
  const totalValue = progress.reduce((s, p) => s + p.value, 0);
  const anyMiles = cards.some((c) => c.unit === "miles");

  return (
    <div className="space-y-5">
      <section className="animate-fade-up rounded-3xl bg-card p-5">
        <h2 className="font-display text-xl font-bold leading-snug text-balance">{title}</h2>
        <p className="mt-1.5 text-ink-soft">{why}</p>
      </section>

      {/* Which card for what. With one card there's nothing to choose between. */}
      {cards.length > 1 && now.some((g) => g.pick.onBonus) && <Groups title="Best card now" groups={now} />}
      {cards.length > 1 && locked && (
        <section className="rounded-3xl bg-card px-4">
          <button
            onClick={() => setShowLater((s) => !s)}
            aria-expanded={showLater}
            className="flex w-full items-center gap-3 py-3.5 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-bold">Best card once unlocked</span>
              <span className="block text-sm text-ink-soft">After you reach every minimum spend</span>
            </span>
            <Icon name="next" className={`size-5 text-ink-faint transition ${showLater ? "rotate-90" : ""}`} />
          </button>
          {showLater && (
            <div className="border-t border-line pb-1">
              <GroupRows groups={later} />
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h2 className="min-w-0 text-sm font-bold text-ink-soft">
            {money(totalValue)} earned in {periodTitle(period, statementDay)}
          </h2>
          <button onClick={onManage} className="shrink-0 text-sm font-bold text-accent">
            Manage
          </button>
        </div>
        {progress.map((p) => (
          <CardPanel key={p.card.id} p={p} />
        ))}
        {anyMiles && <p className="px-1 text-xs text-ink-faint">Miles valued at {mileValue}¢ each.</p>}
      </section>

      {untagged.length > 0 && <Unassigned rows={untagged} cards={cards} onAssign={onAssign} />}
    </div>
  );
}

function Groups({ title, groups }: { title: string; groups: CardGroup[] }) {
  return (
    <section className="rounded-3xl bg-card px-4 pt-4 pb-1">
      <h2 className="font-bold">{title}</h2>
      <GroupRows groups={groups} />
    </section>
  );
}

function GroupRows({ groups }: { groups: CardGroup[] }) {
  return (
    <ul className="divide-y divide-line">
      {groups.map(({ pick, categories }) => (
        <li key={`${pick.card.id}:${pick.pct}`} className="flex items-center gap-3 py-3">
          <span className="min-w-0 flex-1">
            <span className="block font-bold break-words">{pick.card.name}</span>
            <span className="block text-sm text-ink-soft">
              {categories.length === CATEGORIES.length
                ? "Everything"
                : categories.map((c) => `${CATEGORY_EMOJI[c] ?? "📦"} ${c}`).join(", ")}
            </span>
          </span>
          <span className={`shrink-0 text-sm font-bold tabular-nums ${pick.onBonus ? "text-good" : "text-ink-soft"}`}>
            {pick.rateLabel}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CardPanel({ p }: { p: CardProgress }) {
  const { card } = p;
  const hasBonus = card.bonusCategories.length > 0 && card.bonusRate > card.baseRate;
  const where = bonusOnAll(card) ? "everything" : listed(card.bonusCategories);
  const base = rateText(card, card.baseRate);
  const bonus = `${rateText(card, card.bonusRate)} on ${where}`;
  const capHit = p.bonusRoom === 0;

  return (
    <article className="animate-fade-up rounded-3xl bg-card p-4">
      <div className="flex items-baseline gap-3">
        <h3 className="min-w-0 flex-1 font-bold break-words">{card.name}</h3>
        <span className="shrink-0 font-bold tabular-nums">{units(p.earned, card.unit)}</span>
      </div>
      <p className="text-sm text-ink-soft tabular-nums">
        {card.last4 && `••${card.last4} · `}
        {money(p.spend)} on {p.charges} charge{p.charges === 1 ? "" : "s"}
        {card.unit === "miles" && p.value > 0 && ` · worth about ${money(p.value)}`}
      </p>
      {p.forOthers > 0 && (
        <p className="mt-0.5 text-xs text-ink-soft tabular-nums">Includes {money(p.forOthers)} you paid for other people.</p>
      )}

      {card.minSpend && (
        <Meter
          label={p.unlocked ? "Minimum spend reached" : "Minimum spend"}
          value={Math.min(p.spend, card.minSpend)}
          max={card.minSpend}
          fill={p.unlocked ? "bg-good" : "bg-accent"}
        />
      )}
      {hasBonus && p.unlocked && card.bonusCap !== null && (
        <Meter label={capHit ? "Bonus cap reached" : "Bonus cap used"} value={p.bonusSpend} max={card.bonusCap} fill="bg-accent" />
      )}

      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex gap-2">
          <dt className="shrink-0 font-bold">Now:</dt>
          <dd className="min-w-0">
            {hasBonus && p.unlocked && !capHit
              ? `${bonus}${!bonusOnAll(card) ? `, ${base} elsewhere` : ""}`
              : `${base} on everything`}
          </dd>
        </div>
        {hasBonus && !p.unlocked && (
          <div className="flex gap-2">
            <dt className="shrink-0 font-bold">Then:</dt>
            <dd className="min-w-0">
              {bonus}, after {moneyWhole(Math.ceil(p.toUnlock))} more
              {p.lockedValue > 0 && ` (adds ${money(p.lockedValue)} for what you've already spent)`}
            </dd>
          </div>
        )}
      </dl>
    </article>
  );
}

function Meter({ label, value, max, fill }: { label: string; value: number; max: number; fill: string }) {
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 text-ink-soft">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums">
          {moneyWhole(value)} of {moneyWhole(max)}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg ring-1 ring-line/50" aria-hidden>
        <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.min(1, value / max) * 100}%` }} />
      </div>
    </div>
  );
}

const PAGE = 8;

/** Charges the app couldn't match to a card: tap Assign, then pick one for each. */
function Unassigned({ rows, cards, onAssign }: { rows: Expense[]; cards: Card[]; onAssign: (id: string, card: string) => void }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const total = rows.reduce((s, e) => s + fullAmount(e), 0);

  return (
    <section className="rounded-3xl bg-card px-4">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 py-3.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block font-bold">
            {rows.length} charge{rows.length === 1 ? " has" : "s have"} no card
          </span>
          <span className="block text-sm text-ink-soft">{money(total)}, not counted above</span>
        </span>
        <span className="shrink-0 text-sm font-bold text-accent">{open ? "Done" : "Assign"}</span>
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {rows.slice(0, shown).map((e) => (
            <li key={e.id} className="space-y-2 py-3">
              <div className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{e.item}</span>
                  <span className="block text-sm text-ink-soft">{dayLabel(e.spent_at)}</span>
                </span>
                <span className="shrink-0 font-bold tabular-nums">{money(fullAmount(e))}</span>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Card for ${e.item}`}>
                {[...cards.map((c) => ({ id: c.id, name: c.name })), { id: "none", name: "No card" }].map((c) => (
                  <button
                    key={c.id}
                    onClick={() => onAssign(e.id, c.id)}
                    className="rounded-full px-3 py-2 text-sm font-semibold ring-1 ring-line transition active:scale-95"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </li>
          ))}
          {rows.length > shown && (
            <li>
              <button onClick={() => setShown((n) => n + PAGE)} className="w-full py-3 text-sm font-bold text-accent">
                Show more ({rows.length - shown} left)
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
