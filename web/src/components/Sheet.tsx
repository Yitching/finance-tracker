import type { ReactNode } from "react";

/** A form that slides up over the screen. Tap outside or press Escape to close. */
export function Sheet({ label, onClose, onSubmit, children }: { label: string; onClose: () => void; onSubmit: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 flex items-end bg-black/40" onClick={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="animate-fade-up mx-auto max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto overscroll-contain rounded-t-3xl bg-card p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
      >
        {children}
      </form>
    </div>
  );
}

export type Scope = "only" | "onwards";

/** Which months a change is for. The Save button repeats the answer. */
export function MonthScope({
  scope,
  onChange,
  name,
  onlyHint,
  onwardsHint,
}: {
  scope: Scope;
  onChange: (s: Scope) => void;
  /** "January", or "Jan bill". */
  name: string;
  onlyHint: string;
  onwardsHint: string;
}) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label="Which months">
      {(
        [
          ["only", `Just ${name}`, onlyHint],
          ["onwards", `${name} and every month after`, onwardsHint],
        ] as const
      ).map(([value, label, hint]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={scope === value}
          onClick={() => onChange(value)}
          className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 text-left ring-1 ${scope === value ? "ring-2 ring-accent" : "ring-line"}`}
        >
          <span
            aria-hidden
            className={`grid size-5 shrink-0 place-items-center rounded-full ring-2 ${scope === value ? "ring-accent" : "ring-line"}`}
          >
            {scope === value && <span className="size-2.5 rounded-full bg-accent" />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold">{label}</span>
            <span className="block text-xs text-ink-soft">{hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export const forMonths = (scope: Scope, name: string) => (scope === "only" ? `for ${name} only` : `from ${name} on`);
