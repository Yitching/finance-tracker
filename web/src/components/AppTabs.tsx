import type { ReactNode } from "react";

export type Tab = "home" | "spending" | "insights" | "trips" | "cards";

const TABS: { id: Tab; icon: string; label: string }[] = [
  { id: "home", icon: "🏠", label: "Home" },
  { id: "spending", icon: "📊", label: "Spending" },
  { id: "insights", icon: "✨", label: "Insights" },
  { id: "trips", icon: "✈️", label: "Trips" },
  { id: "cards", icon: "💳", label: "Cards" },
];

/**
 * The top of every main screen: a title row (with Settings), then the module tabs, which
 * stick to the top as you scroll so every screen is always one tap away.
 */
export function AppTop({
  title,
  subtitle,
  extra,
  active,
  onTab,
  onSettings,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Anything else for the title row, e.g. the streak chip on Home. */
  extra?: ReactNode;
  active: Tab;
  onTab: (tab: Tab) => void;
  onSettings: () => void;
}) {
  return (
    <>
      <header className="@container flex items-center justify-between gap-3 px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-extrabold tracking-tight @min-[18rem]:text-xl @min-[28rem]:text-2xl">{title}</h1>
          {subtitle && <p className="truncate text-sm text-ink-soft">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {extra}
          <button
            onClick={onSettings}
            aria-label="Settings"
            className="-mr-2 grid size-10 place-items-center rounded-full bg-card text-xl shadow-sm ring-1 ring-line transition active:scale-95"
          >
            ⚙️
          </button>
        </div>
      </header>
      <nav
        aria-label="Sections"
        className="sticky top-[env(safe-area-inset-top,0px)] z-20 bg-bg px-4 pt-1 pb-3"
      >
        <div role="tablist" className="grid grid-cols-5 gap-1 rounded-2xl bg-card p-1 shadow-sm ring-1 ring-line">
          {TABS.map((t) => {
            const on = t.id === active;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => onTab(t.id)}
                className={`grid min-w-0 justify-items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[11px] font-bold transition active:scale-95 ${
                  on ? "bg-ink text-bg" : "text-ink-soft"
                }`}
              >
                <span className="text-lg leading-none" aria-hidden>
                  {t.icon}
                </span>
                <span className="max-w-full truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
