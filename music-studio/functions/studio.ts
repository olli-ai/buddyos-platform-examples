import { body, error, json, requireUser, studio, text } from "../lib/http";
import { buddyos, BuddyOSError } from "../lib/buddyos";

// Only before the studio exists:
// GET  /api/studio → the personas that can play the songs
// POST /api/studio { name, persona } → set it up; you become its owner
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  if (await studio()) return error("the studio is already set up", 409);
  try {
    const personas = (await buddyos("list_personas")).filter((p) => p.can_edit !== false);
    if (req.method === "GET") return json(personas.map((p) => ({ id: p.id, name: p.name })));
    if (req.method !== "POST") return error("method not allowed", 405);
    const b = await body(req);
    const name = text(b.name, 60);
    const persona = personas.find((p) => p.id === b.persona);
    if (!name || !persona) return error("give the studio a name and choose a persona");
    await buddyos("set_persona_content", { persona_id: persona.id, enabled: true });
    await db.from("studios").insert({ name, persona: persona.id, persona_name: persona.name, persona_code: persona.custom_code || null });
    return json({ ok: true }, 201);
  } catch (e) {
    if (e instanceof BuddyOSError) return error(e.message, 502);
    throw e;
  }
}
