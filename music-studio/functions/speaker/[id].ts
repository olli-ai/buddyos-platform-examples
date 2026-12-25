import { body, error, isId, json, requireUser, studio } from "../../lib/http";
import { buddyos, BuddyOSError } from "../../lib/buddyos";

// For the studio's owner:
// POST   /api/speaker/:id { step: "upload" }, then { step: "publish" } → the speaker can play the song
// DELETE /api/speaker/:id → decline it, or take it off the speaker
//
// Two steps, because a function has 10 seconds. Each can safely run again.
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  const s = await studio();
  if (s?.owner !== me) return error("only the studio's owner can do this", 403);
  const ask = isId(req.params.id) && (await db.from("requests").select("id, name, recording, status, audio_path, episode").eq("id", req.params.id).single());
  if (!ask) return error("song not found", 404);
  try {
    if (req.method === "DELETE") {
      if (ask.episode) await buddyos("delete_episode", { episode_id: ask.episode }).catch(ignoreMissing);
      await db.from("requests").delete().eq("id", ask.id);
      return json({ ok: true });
    }
    if (req.method !== "POST") return error("method not allowed", 405);
    const { step } = await body(req);
    if (step === "upload") {
      if (!ask.audio_path) await upload(req, ask);
    } else if (step === "publish") {
      if (!ask.audio_path) return error("upload the song first", 409);
      if (ask.status !== "live") await publish(s, ask);
    } else return error("step is upload or publish");
    return json({ ok: true });
  } catch (e) {
    if (e instanceof BuddyOSError) return error(e.message, 502);
    throw e;
  }
}

const ignoreMissing = (e: Error) => {
  if (!/not found/i.test(e.message)) throw e;
};

// BuddyOS downloads the audio from this app and keeps its own copy, so the file is open to
// anyone with its (unguessable) address just until that's done.
async function upload(req: ColoaRequest, ask: any) {
  await db.from("recordings").update({ open: true }).eq("id", ask.recording);
  try {
    const [saved] = await buddyos("upload_story_file", { kind: "audio", url: `https://${req.headers.host}/_coloa/files/recordings/${ask.recording}` });
    await db.from("requests").update({ audio_path: saved.path, status: "uploaded" }).eq("id", ask.id);
  } finally {
    await db.from("recordings").update({ open: false }).eq("id", ask.recording);
  }
}

// The song becomes an episode of the persona's "songs" collection, which the assistant
// searches when someone asks for it.
async function publish(s: any, ask: any) {
  let id = s.collection;
  if (!id) {
    const [made] = await buddyos("create_collection", {
      original_language: "en", persona_id: s.persona, title: `${s.name} songs`, description: "Songs and music made by our listeners.",
    });
    id = made.id;
    await db.from("studios").update({ collection: id }).eq("id", s.id);
  }
  const mark = `A song made in ${s.name}. Ref ${ask.id}`; // finds the song again if the last try stopped halfway
  const [now] = await buddyos("get_collection", { collection_id: id });
  const said = (e: any) => e.translations?.[0] ?? {};
  let episode = now.episodes?.find((e: any) => said(e).text === mark);
  if (!episode) {
    const taken = now.episodes?.some((e: any) => said(e).title?.toLowerCase() === ask.name.toLowerCase());
    if (taken) throw new BuddyOSError(`The speaker already has a song called "${ask.name}". Ask for a different name.`);
    [episode] = await buddyos("add_episode", { collection_id: id, language: "en", title: ask.name, text: mark, audio_path: ask.audio_path });
  }
  await buddyos("publish_collection", { collection_id: id });
  await db.from("requests").update({ status: "live", episode: episode.id }).eq("id", ask.id);
}
