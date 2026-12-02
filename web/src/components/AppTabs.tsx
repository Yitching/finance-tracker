import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icons";

export type Tab = "home" | "spending" | "insights" | "trips" | "cards";

const TABS: { id: Tab; icon: IconName; label: string }[] = [
  { id: "home", icon: "home", label: "Home" },
  { id: "spending", icon: "spending", label: "Spending" },
  { id: "insights", icon: "insights", label: "Insights" },
  { id: "trips", icon: "trips", label: "Trips" },
  { id: "cards", icon: "cards", label: "Cards" },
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
          <h1 className="font-display truncate text-xl font-extrabold tracking-tight @min-[22rem]:text-2xl">{title}</h1>
          {subtitle && <p className="truncate text-sm text-ink-soft">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {extra}
          <button
            onClick={onSettings}
            aria-label="Settings"
            className="-mr-1 grid size-10 place-items-center rounded-full text-ink ring-1 ring-line transition active:scale-95"
          >
            <Icon name="settings" />
          </button>
        </div>
      </header>
      <nav
        aria-label="Sections"
        className="sticky top-[env(safe-area-inset-top,0px)] z-20 bg-bg px-4 pt-1 pb-2"
      >
        <div role="tablist" className="grid grid-cols-5 border-b border-line">
          {TABS.map((t) => {
            const on = t.id === active;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => onTab(t.id)}
                className={`relative grid min-w-0 justify-items-center gap-1 px-0.5 pt-1 pb-2 text-[11px] font-bold transition active:scale-95 ${
                  on ? "text-accent" : "text-ink-faint"
                }`}
              >
                <Icon name={t.icon} className="size-5" />
                <span className="max-w-full truncate">{t.label}</span>
                {on && <span className="absolute inset-x-[22%] -bottom-px h-[3px] rounded-full bg-accent" aria-hidden />}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
