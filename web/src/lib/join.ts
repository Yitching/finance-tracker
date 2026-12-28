const URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/join`;

/** Makes an account with an invite code. Returns what went wrong, or null if it worked. */
export async function join(code: string, email: string, password: string): Promise<string | null> {
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, email, password }),
    });
    if (res.ok) return null;
    const body = await res.json().catch(() => null);
    return typeof body?.error === "string" ? body.error : "Couldn't make the account. Try again?";
  } catch {
    return "Couldn't connect. Check your internet and try again.";
  }
}
