export type Theme = "system" | "light" | "dark" | "midnight";

// Also read by the inline script in index.html, so the right colours show before React loads.
const KEY = "lazy-ledger.theme";

export function savedTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" || t === "midnight" ? t : "system";
  } catch {
    return "system";
  }
}

const BAR = { light: "#fff3e6", dark: "#000000", midnight: "#131b30" };
const prefersDark = () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;

/** Phone status bar colour, matching each theme's background. */
export function syncStatusBar() {
  const { theme, palette } = document.documentElement.dataset;
  const dark = theme === "dark" || (theme !== "light" && prefersDark());
  const bar = palette === "midnight" ? BAR.midnight : dark ? BAR.dark : BAR.light;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
}

// "System" follows the phone, so keep the bar in step when the phone switches.
if (typeof window !== "undefined") {
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", syncStatusBar);
}

export function applyTheme(theme: Theme) {
  const { dataset } = document.documentElement;
  // Midnight is Dark with its own colours on top, so every dark tint still applies.
  if (theme === "system") delete dataset.theme;
  else dataset.theme = theme === "midnight" ? "dark" : theme;
  if (theme === "midnight") dataset.palette = theme;
  else delete dataset.palette;
  syncStatusBar();
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Private mode etc.: the choice still applies until the app closes.
  }
}
