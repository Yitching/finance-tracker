import { createClient, type Session } from "@supabase/supabase-js";
import { OfflineError } from "./net";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !key) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local and fill it in.",
  );
}

// The library's own default name, spelled out so the saved session can be read while offline.
const storageKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;

/**
 * When a sign-in can't be renewed (no connection), the library sends requests signed out. Those
 * come back empty rather than failing, which would look like having no expenses. Refuse them.
 */
const signedInFetch: typeof fetch = async (input, init) => {
  const target = input instanceof Request ? input.url : String(input);
  if (/\/(rest|functions)\/v1\//.test(target)) {
    const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("Authorization");
    if (!auth || auth === `Bearer ${key}`) throw new OfflineError();
  }
  return fetch(input, init);
};

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey },
  global: { fetch: signedInFetch },
});

/** Who is signed in on this phone, even if the session needs renewing and there's no connection. */
export function savedUserId(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Session | null;
    return s?.refresh_token && s.user?.id ? s.user.id : null;
  } catch {
    return null;
  }
}

/**
 * Let the next request renew the sign-in at once. After a failed renewal (a weak signal as the app
 * wakes) the library answers "failed" for a minute without asking the server, so "Try again" did
 * nothing even with the connection back. It has no public way to skip that wait.
 */
export function allowRenewal() {
  const auth = supabase.auth as unknown as { lastRefreshFailure?: unknown };
  if (auth.lastRefreshFailure) auth.lastRefreshFailure = null;
}
