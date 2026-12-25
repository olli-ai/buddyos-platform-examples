import { body, error, isId, json, requireUser, studio } from "../lib/http";

// GET  /api/speaker → what the studio's owner has to decide on, and what the speaker plays
// POST /api/speaker { song } → ask to put my song on the speaker
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  const s = await studio();
  if (!s) return error("the studio isn't set up yet", 409);
  if (req.method === "GET") {
    if (s.owner !== me) return error("only the studio's owner can do this", 403);
    return json(await db.from("requests").select("id, name, recording, status").eq("boss", me).order("created_at").limit(200));
  }
  if (req.method !== "POST") return error("method not allowed", 405);
  const { song: id } = await body(req);
  const song = isId(id) && (await db.from("songs").select("name, recording").eq("id", id).single());
  if (!song) return error("song not found", 404);
  if (await db.from("requests").select("id").eq("recording", song.recording).single()) return error("you already asked for this song", 409);
  await db.from("requests").insert({ boss: s.owner, studio: s.id, recording: song.recording, name: song.name });
  return json({ ok: true }, 201);
}
