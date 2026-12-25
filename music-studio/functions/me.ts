import { json, requireUser, studio } from "../lib/http";

// GET /api/me → who I am, and the studio (null until someone sets it up)
export default async function () {
  const me = requireUser();
  if (me instanceof Response) return me;
  const s = await studio();
  return json({ email: auth.email, boss: s?.owner === me, studio: s && { name: s.name, speaker: s.persona_name } });
}
