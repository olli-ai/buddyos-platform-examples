export const json = (data: unknown, status = 200) => Response.json(data, { status });
export const error = (message: string, status = 400) => Response.json({ error: message }, { status });

/** The signed-in user's id, or a 401 response. */
export function requireUser(): string | Response {
  return auth.user ?? error("sign in first", 401);
}

/** Request bodies are JSON; a missing or broken body reads as {}. */
export async function body(req: ColoaRequest): Promise<Record<string, any>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    return {};
  }
}

/** Trimmed text of at most `max` characters, or null when it's missing or too long. */
export function text(v: unknown, max: number): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t && t.length <= max ? t : null;
}

/** Ids are UUIDs; anything else is "not found" rather than a database error. */
export const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

export const studio = () =>
  db.from("studios").select("id, owner, name, persona, persona_name, persona_code, collection").eq("key", "main").single();
