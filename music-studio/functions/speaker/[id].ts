import { error, isId, json, requireUser, studio } from "../../lib/http";

// For the studio's owner:
// POST   /api/speaker/:id → approve it: the voice assistant can play the song (functions/mcp.ts)
// DELETE /api/speaker/:id → decline it, or take it off the speaker
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  const s = await studio();
  if (s?.owner !== me) return error("only the studio's owner can do this", 403);
  const ask = isId(req.params.id) && (await db.from("requests").select("id, name, status").eq("id", req.params.id).single());
  if (!ask) return error("song not found", 404);
  if (req.method === "DELETE") {
    await db.from("requests").delete().eq("id", ask.id);
    return json({ ok: true });
  }
  if (req.method !== "POST") return error("method not allowed", 405);
  if (ask.status === "live") return json({ ok: true });
  // People ask for songs by name, so two on the speaker can't share one.
  const live = await db.from("requests").select("name").eq("status", "live").limit(200);
  if (live.length >= 200) return error("The speaker holds 200 songs. Take one off first.", 409);
  if (live.some((r: any) => r.name.toLowerCase() === ask.name.toLowerCase()))
    return error(`The speaker already has a song called "${ask.name}". Ask for a different name.`, 409);
  await db.from("requests").update({ status: "live" }).eq("id", ask.id);
  return json({ ok: true });
}
