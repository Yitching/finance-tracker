import { failureKind, isOffline, must } from "./net";
import { savedUserId, supabase } from "./supabase";

/**
 * Settings are saved on this phone first, then to your account. Until the account has a change
 * it's listed here, so opening the app again sends it instead of overwriting it with the old value.
 */
const keyFor = (userId: string) => `unsaved-settings:${userId}`;

function unsaved(userId: string): Record<string, unknown> {
  try {
    return (JSON.parse(localStorage.getItem(keyFor(userId)) ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}
function write(userId: string, next: Record<string, unknown>) {
  try {
    if (Object.keys(next).length) localStorage.setItem(keyFor(userId), JSON.stringify(next));
    else localStorage.removeItem(keyFor(userId));
    return true;
  } catch {
    return false;
  }
}
/** Drop a change from the list, unless it has been changed again since. */
function settle(userId: string, column: string, value: unknown) {
  const { [column]: current, ...rest } = unsaved(userId);
  if (JSON.stringify(current) === JSON.stringify(value)) write(userId, rest);
}

// Changed since the app opened: a slow first load mustn't undo it either.
const touched = new Set<string>();

/** True when this phone's value is newer than what the account would answer. */
export function isNewerHere(column: string) {
  const userId = savedUserId();
  return userId !== null && (touched.has(`${userId}:${column}`) || column in unsaved(userId));
}

const upsert = (userId: string, values: Record<string, unknown>) =>
  must(supabase.from("user_settings").upsert({ user_id: userId, ...values, updated_at: new Date().toISOString() }));

/** Save one setting. Without a connection it's sent later; throws only if it can't be kept or is refused. */
export async function saveSetting(column: string, value: unknown) {
  const userId = savedUserId();
  if (!userId) return;
  touched.add(`${userId}:${column}`);
  const kept = write(userId, { ...unsaved(userId), [column]: value });
  try {
    await upsert(userId, { [column]: value });
  } catch (e) {
    if (kept && failureKind(e) !== "rejected") return;
    settle(userId, column, value);
    throw e;
  }
  settle(userId, column, value);
}

/** Send settings the account hasn't got yet. */
async function sendUnsaved(userId: string) {
  if (isOffline()) return;
  for (const [column, value] of Object.entries(unsaved(userId))) {
    touched.add(`${userId}:${column}`);
    try {
      await upsert(userId, { [column]: value });
      settle(userId, column, value);
    } catch (e) {
      if (failureKind(e) === "rejected") settle(userId, column, value);
    }
  }
}

/** Keep trying: now, when the connection or the app comes back, and every minute. */
export function keepSettingsSynced(userId: string) {
  const go = () => {
    if (document.visibilityState === "visible") void sendUnsaved(userId);
  };
  go();
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", go);
  const timer = window.setInterval(go, 60_000);
  return () => {
    window.removeEventListener("online", go);
    document.removeEventListener("visibilitychange", go);
    window.clearInterval(timer);
  };
}
