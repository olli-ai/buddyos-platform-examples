import { error, isId, json, requireUser } from "../../lib/http";
import { buddyos, BuddyOSError } from "../../lib/buddyos";

// GET    /api/songs/:id → the song with its notes
// DELETE /api/songs/:id → delete it, on the speaker too. The page then deletes the audio file.
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  const song = isId(req.params.id) && (await db.from("songs").select("id, name, music, recording").eq("id", req.params.id).single());
  if (!song) return error("song not found", 404);
  if (req.method === "GET") return json(song);
  if (req.method !== "DELETE") return error("method not allowed", 405);
  const asked = await db.from("requests").select("id, episode").eq("recording", song.recording).single();
  if (asked?.episode) {
    try {
      await buddyos("delete_episode", { episode_id: asked.episode });
    } catch (e) {
      if (!(e instanceof BuddyOSError)) throw e;
      if (!/not found/i.test(e.message)) return error("We couldn't take the song off the speaker. Please try again.", 502);
    }
  }
  if (asked) await db.from("requests").delete().eq("id", asked.id);
  await db.from("songs").delete().eq("id", song.id);
  return json({ recording: song.recording });
}
