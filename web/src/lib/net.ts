/** Thrown before a request that can't work: the phone is offline, or sign-in couldn't be renewed. */
export class OfflineError extends Error {
  constructor() {
    super("Offline");
    this.name = "OfflineError";
  }
}

/** The browser is sure there's no connection. (`onLine` can be wrongly true, never wrongly false.) */
export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Run a request, giving up after `ms` so a dead connection can't hang a screen. The request itself
 * may still land later, so whatever is retried must be safe to repeat.
 */
export async function within<T>(request: PromiseLike<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new OfflineError()), ms);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Await a Supabase query and throw its error, so a failed save can't pass for a good one. */
export async function must<T>(query: PromiseLike<{ data: T; error: unknown }>, ms = 15_000): Promise<T> {
  if (isOffline()) throw new OfflineError();
  const { data, error } = await within(query, ms);
  if (error) throw error;
  return data;
}

type Failure = { name?: string; code?: string; message?: string; context?: unknown };

/** "offline": never reached the server. "server": it had a problem, try later. "rejected": trying again won't help. */
export function failureKind(e: unknown): "offline" | "server" | "rejected" {
  const f = (e ?? {}) as Failure;
  if (isOffline() || f.name === "OfflineError" || f.name === "FunctionsFetchError") return "offline";
  if (f.context instanceof Response) {
    const s = f.context.status;
    return s >= 400 && s < 500 && ![401, 408, 429].includes(s) ? "rejected" : "server";
  }
  // The database client hands back thrown errors as text: "OfflineError: Offline".
  if (/^OfflineError|failed to fetch|networkerror|load failed/i.test(f.message ?? "")) return "offline";
  return /^(22|23|42|PGRST2)/.test(f.code ?? "") ? "rejected" : "server";
}

/** The server's own explanation, when a function sent one ("Keep it under 500 characters"). */
export async function serverMessage(e: unknown): Promise<string | null> {
  const context = ((e ?? {}) as Failure).context;
  if (!(context instanceof Response)) return null;
  try {
    const body = (await context.clone().json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}

/** "You're offline." / "Couldn't connect." / "Something went wrong.", for a toast. */
export const whyFailed = (e: unknown) =>
  failureKind(e) !== "offline" ? "Something went wrong." : isOffline() ? "You're offline." : "Couldn't connect.";
