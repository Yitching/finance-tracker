// The categories an expense can have: the built-in ones plus the user's own.

import { CATEGORIES } from "./ai.ts";

type Settings = { custom_categories?: unknown } | null;
type Client = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

/** Built-in categories, then the user's own. Only the built-in ones if theirs can't be read. */
export async function categoriesFor(client: Client, userId: string): Promise<string[]> {
  const { data } = await client.from("user_settings").select("custom_categories").eq("user_id", userId).maybeSingle();
  const own = (data as Settings)?.custom_categories;
  const names = (Array.isArray(own) ? own : [])
    .map((c) => (c as { name?: unknown } | null)?.name)
    .filter((n): n is string => typeof n === "string" && n.trim() !== "" && n.length <= 30);
  return [...new Set<string>([...CATEGORIES, ...names])];
}

/** Added to the prompt when the user has their own: when to pick one over a built-in category. */
export function ownCategoriesNote(categories: string[]): string {
  const own = categories.slice(CATEGORIES.length);
  if (!own.length) return "";
  return `\nThe user made these extra categories: ${own.map((c) => JSON.stringify(c)).join(", ")}. Use one only when the text clearly points to it, such as naming it or its purpose ("scarf 40 christmas gift" → a "Christmas gifts" category). Otherwise use the usual category.`;
}
