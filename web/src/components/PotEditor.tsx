import { useState } from "react";
import { money, moneyWhole } from "../lib/money";
import { allCategories, existingCategory, guessEmoji, MAX_NAME, newCategory, suggestColour, type CustomCategory } from "../lib/customCategories";
import { amountIn, applyPotChange, inMonth, removePotFrom, type Pot, type PotChange, type PotKind } from "../lib/pots";
import type { PeriodKey } from "../lib/period";
import type { PaletteColour } from "../lib/categoryStyle";
import { CATEGORY_EMOJI } from "../lib/types";
import { EmojiPicker, LookPicker, LookTile } from "./LookPicker";
import { forMonths, MonthScope, Sheet, type Scope } from "./Sheet";

const amt = (n: number) => (Number.isInteger(n) ? moneyWhole(n) : money(n));
const NEW = "+new";

export type PotsEdit = { pots: Pot[]; changes: PotChange[]; category?: CustomCategory };

/**
 * Add or edit one pot, seen from one month. What applies to every month (name, emoji, category)
 * sits apart from what's set by month (the amount), and the Save button says which it will do.
 */
export function PotEditor({
  pot,
  pots,
  changes,
  month,
  onSave,
  onClose,
}: {
  /** The pot as stored; null to add one. */
  pot: Pot | null;
  pots: Pot[];
  changes: PotChange[];
  month: { key: PeriodKey; prevKey: PeriodKey; nextKey: PeriodKey; name: string; nextName: string };
  /** `said` describes what was done, for the message with Undo. */
  onSave: (next: PotsEdit, said: string) => void;
  onClose: () => void;
}) {
  const { key, name: monthName } = month;
  const now = pot ? amountIn(pot.id, pot.amount, key, changes) : null;
  // It exists in this month alone, so its amount can't differ anywhere else.
  const single = !!pot && pot.from === key && pot.to === key;
  const firstScope: Scope = !pot || single || !changes.some((c) => c.pot === pot.id && c.period === key && c.scope === "onwards") ? "only" : "onwards";

  const [kind, setKind] = useState<PotKind>(pot?.kind ?? "spend");
  const [name, setName] = useState(pot?.name ?? "");
  const [emoji, setEmoji] = useState<string | null>(pot?.emoji ?? null);
  // A new category's look: the pot's icon and a free colour, until you pick.
  const [catEmoji, setCatEmoji] = useState<string | null>(null);
  const [catColour, setCatColour] = useState<PaletteColour | null>(null);
  const [picking, setPicking] = useState(false);
  // null: nothing picked yet, so a new pot suggests a category with its own name.
  const [category, setCategory] = useState<string | null>(pot?.category ?? null);
  const [label, setLabel] = useState<string | null>(null);
  const [amount, setAmount] = useState(now ? String(now.amount) : "");
  const [saved, setSaved] = useState(String(pot?.saved ?? 0));
  const [scope, setScope] = useState<Scope>(firstScope);
  // Take a pot that's in many months out of all but this one.
  const [onlyHere, setOnlyHere] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spend = kind === "spend";
  const same = existingCategory(name);
  const chosen = category ?? same ?? (pot ? null : NEW);
  const making = spend && chosen === NEW;
  const labelText = label ?? name;
  const face = emoji ?? (making && catEmoji ? catEmoji : chosen && chosen !== NEW && spend ? (CATEGORY_EMOJI[chosen] ?? guessEmoji(name)) : kind === "save" && !name ? "💰" : guessEmoji(name));
  const catFace = catEmoji ?? face;
  const catShade = catColour ?? suggestColour();
  const shares = spend && chosen ? pots.find((p) => p.id !== pot?.id && p.kind === "spend" && p.category === chosen && inMonth(p, key)) : undefined;
  const laterPlans = !!pot && changes.some((c) => c.pot === pot.id && c.period > key);

  const n = Number(amount);
  const amountSet = !!pot && spend && (Math.round(n * 100) / 100 !== now!.amount || scope !== firstScope);
  const detailsSet =
    !!pot && (name.trim() !== pot.name || face !== pot.emoji || (spend && chosen !== pot.category) || (!spend && (n !== pot.amount || Number(saved) !== pot.saved)));
  const button = !pot
    ? `Add ${spend ? forMonths(scope, monthName) : `from ${monthName} on`}`
    : onlyHere
      ? `Keep in ${monthName} only`
      : amountSet
      ? `Save ${forMonths(scope, monthName)}`
      : detailsSet
        ? "Save for every month"
        : "Save";

  function save() {
    const potName = name.trim();
    if (!potName) return setError("Give the pot a name.");
    if (!amount.trim() || !Number.isFinite(n) || n <= 0) return setError("Enter an amount over $0.");
    const savedN = Number(saved || 0);
    if (!spend && (!Number.isFinite(savedN) || savedN < 0)) return setError("Saved so far should be $0 or more.");
    let made: CustomCategory | undefined;
    let cat: string | null = null;
    if (spend) {
      if (!chosen) return setError("Choose which spending fills this pot.");
      if (making) {
        if (!labelText.trim()) return setError("Give the new category a name.");
        cat = existingCategory(labelText);
        if (!cat) {
          made = newCategory(labelText, catFace, catShade);
          cat = made.name;
        }
      } else cat = chosen;
    }
    const value = Math.round(n * 100) / 100;

    if (!pot) {
      const added: Pot = {
        id: crypto.randomUUID(),
        name: potName,
        emoji: face,
        kind,
        category: cat,
        amount: value,
        saved: Math.round(savedN * 100) / 100,
        from: key,
        ...(spend && scope === "only" ? { to: key } : {}),
      };
      return onSave({ pots: [...pots, added], changes, category: made }, `${potName} added ${forMonths(spend ? scope : "onwards", monthName)}`);
    }

    if (onlyHere) {
      const here: Pot = { ...pot, name: potName, emoji: face, category: cat, amount: value, from: key, to: key };
      return onSave(
        { pots: pots.map((p) => (p.id === pot.id ? here : p)), changes: changes.filter((c) => c.pot !== pot.id), category: made },
        `${potName} is now in ${monthName} only`,
      );
    }

    let next: Pot = { ...pot, name: potName, emoji: face, category: cat };
    let nextChanges = changes;
    if (!spend) next = { ...next, amount: value, saved: Math.round(savedN * 100) / 100 };
    else if (amountSet) {
      if (single) {
        next = { ...next, amount: value };
        nextChanges = changes.filter((c) => c.pot !== pot.id);
      } else nextChanges = applyPotChange(changes, { pot: pot.id, period: key, amount: value, scope });
      // "Every month after" brings back a pot that was due to stop.
      if (scope === "onwards") {
        const { to: _to, ...open } = next;
        next = open;
      }
    }
    const said = amountSet ? `${potName} is ${amt(value)} ${forMonths(scope, monthName)}` : `${potName} saved for every month`;
    onSave({ pots: pots.map((p) => (p.id === pot.id ? next : p)), changes: nextChanges, category: made }, said);
  }

  const undoHere = pot && spend && !single ? changes.find((c) => c.pot === pot.id && c.period === key) : undefined;
  // Earlier months keep a pot they had; one that starts here just goes.
  const hadBefore = !!pot && inMonth(pot, month.prevKey);
  const heading = "text-xs font-bold tracking-wide text-ink-soft uppercase";
  const field = "w-full min-w-0 rounded-2xl bg-bg px-4 py-3 outline-none ring-1 ring-line focus:ring-accent";

  return (
    <Sheet label={pot ? `Edit ${pot.name}` : "Add a pot"} onClose={onClose} onSubmit={save}>
      <div className="space-y-4" onInput={() => setError(null)} onClick={() => setError(null)}>
      <h2 className="text-lg font-bold break-words">{pot ? `Edit ${pot.name}` : "Add a pot"}</h2>

      {!pot && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Kind of pot">
          {(
            [
              ["spend", "Spending limit", "Fills as you spend"],
              ["save", "Saving goal", "You top it up"],
            ] as const
          ).map(([value, title, hint]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => setKind(value)}
              className={`rounded-2xl px-4 py-2.5 text-left ring-1 ${kind === value ? "ring-2 ring-accent" : "ring-line"}`}
            >
              <span className="block text-sm font-bold">{title}</span>
              <span className="block text-xs text-ink-soft">{hint}</span>
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {pot && <h3 className={heading}>Same in every month</h3>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPicking((p) => !p)}
            aria-expanded={picking}
            aria-label={`Emoji ${face}. Change`}
            className="grid size-12 shrink-0 place-items-center rounded-2xl bg-bg text-2xl ring-1 ring-line active:scale-95"
          >
            {face}
          </button>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder="Name, e.g. Christmas gifts"
            aria-label="Pot name"
            autoFocus={!pot}
            className={`${field} font-bold`}
          />
        </div>
        {picking && (
          <div className="animate-fade-up rounded-2xl bg-bg p-2">
            <EmojiPicker value={face} onChange={setEmoji} label="Pot icon" />
          </div>
        )}

        {spend && (
          <div className="space-y-2">
            <p className="text-sm text-ink-soft">Which spending fills this pot?</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
              {[NEW, ...allCategories()].map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={chosen === c}
                  onClick={() => setCategory(c)}
                  className={`max-w-full truncate rounded-full px-3 py-1.5 text-sm ring-1 ${
                    chosen === c ? "bg-accent font-bold text-on-accent ring-accent" : c === NEW ? "font-bold text-accent ring-line" : "ring-line"
                  }`}
                >
                  {c === NEW ? "+ New category" : `${CATEGORY_EMOJI[c] ?? "📦"} ${c}`}
                </button>
              ))}
            </div>
            {making && (
              <div className="space-y-1.5 rounded-2xl bg-bg p-3">
                <div className="flex items-end gap-2">
                  <LookTile emoji={catFace} colour={catShade} />
                <label className="min-w-0 flex-1 text-sm text-ink-soft">
                  New category name
                  <input
                    value={labelText}
                    onChange={(e) => setLabel(e.target.value)}
                    maxLength={MAX_NAME}
                    className="mt-1 w-full rounded-xl bg-card px-3 py-2 text-base font-medium text-ink outline-none ring-1 ring-line focus:ring-accent"
                  />
                </label>
                </div>
                {existingCategory(labelText) ? (
                  <p className="text-sm text-ink-soft">You already have {existingCategory(labelText)}, so this will use it.</p>
                ) : (
                  <LookPicker emoji={catFace} colour={catShade} onEmoji={setCatEmoji} onColour={setCatColour} />
                )}
                <p className="text-xs text-ink-soft">
                  It starts empty. Pick it on an expense, or mention it as you type: “scarf 40 {(labelText.trim() || "Christmas gifts").toLowerCase()}”.
                </p>
              </div>
            )}
            {shares && (
              <p className="text-sm text-ink-soft">
                {shares.emoji} {shares.name} also counts {chosen}, so the same spending will fill both.
              </p>
            )}
            {pot && chosen !== pot.category && (
              <p className="text-sm text-ink-soft">Past months will count this category for the pot too.</p>
            )}
          </div>
        )}
        {!spend && (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["Goal ($)", amount, setAmount],
                ["Saved so far ($)", saved, setSaved],
              ] as const
            ).map(([text, value, set]) => (
              <label key={text} className="text-sm text-ink-soft">
                {text}
                <input value={value} onChange={(e) => set(e.target.value)} inputMode="decimal" className={`${field} mt-1 text-lg font-bold text-ink tabular-nums`} />
              </label>
            ))}
            <p className="col-span-2 text-sm text-ink-soft">One goal that carries over from month to month.</p>
          </div>
        )}
      </div>

      {pot && spend && !single && (
        <div className="space-y-2">
          <h3 className={heading}>Months this pot is in</h3>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Months this pot is in">
            {(
              [
                [false, pot.from || pot.to ? "Several months" : "Every month", "As it is now"],
                [true, `${monthName} only`, "Leaves all other months"],
              ] as const
            ).map(([value, title, hint]) => (
              <button
                key={title}
                type="button"
                role="radio"
                aria-checked={onlyHere === value}
                onClick={() => setOnlyHere(value)}
                className={`rounded-2xl px-4 py-2.5 text-left ring-1 ${onlyHere === value ? "ring-2 ring-accent" : "ring-line"}`}
              >
                <span className="block text-sm font-bold">{title}</span>
                <span className="block text-xs text-ink-soft">{hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {spend && (
        <div className="space-y-2">
          <h3 className={heading}>Amount in {monthName}</h3>
          <label className="flex items-center gap-1.5 rounded-2xl bg-bg px-4 py-3 text-2xl font-extrabold ring-1 ring-line focus-within:ring-accent">
            $
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              aria-label="Amount"
              placeholder="0"
              className="w-full min-w-0 bg-transparent tabular-nums outline-none"
            />
          </label>
          {!onlyHere && (
          <MonthScope
            scope={scope}
            onChange={setScope}
            name={monthName}
            onlyHint={
              !pot || single
                ? "The pot isn't in any other month"
                : inMonth(pot, month.nextKey)
                  ? `${month.nextName} stays at ${amt(amountIn(pot.id, pot.amount, month.nextKey, changes).amount)}`
                  : `The pot stops after ${monthName}`
            }
            onwardsHint={
              !pot
                ? "Earlier months won't have it"
                : laterPlans
                  ? "Replaces what you've set for later months"
                  : "The new usual amount. Earlier months keep theirs"
            }
          />
          )}
        </div>
      )}

      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <button className="w-full rounded-2xl bg-accent px-5 py-3 font-bold text-on-accent transition active:scale-[0.98]">{button}</button>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          {pot ? (
            <button
              type="button"
              onClick={() =>
                onSave(
                  removePotFrom(pots, changes, pot.id, key, month.prevKey),
                  hadBefore ? `${pot.name} removed from ${monthName} on` : `${pot.name} deleted`,
                )
              }
              className="py-2 text-sm font-medium text-danger"
            >
              {hadBefore ? `Remove from ${monthName} on` : "Delete pot"}
            </button>
          ) : (
            <span />
          )}
          {hadBefore && (
            <button
              type="button"
              onClick={() =>
                onSave(
                  { pots: pots.filter((p) => p.id !== pot!.id), changes: changes.filter((c) => c.pot !== pot!.id) },
                  `${pot!.name} deleted from every month`,
                )
              }
              className="py-2 text-sm font-medium text-danger"
            >
              Delete from every month
            </button>
          )}
          {undoHere && (
            <button
              type="button"
              onClick={() =>
                onSave({ pots, changes: changes.filter((c) => c !== undoHere) }, `${monthName}'s amount for ${pot!.name} is undone`)
              }
              className="py-2 text-sm font-medium text-ink-soft"
            >
              Undo {monthName}'s amount
            </button>
          )}
          <button type="button" onClick={onClose} className="px-2 py-2 text-sm font-medium text-ink-soft">
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
}
