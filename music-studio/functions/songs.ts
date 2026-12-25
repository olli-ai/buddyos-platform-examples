import { body, error, isId, json, requireUser, text } from "../lib/http";
import { cleanMusic } from "../lib/music";

// GET  /api/songs → my songs, newest first
// POST /api/songs { name, music, recording } → save one; `recording` is the uploaded audio's id
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  if (req.method === "GET") {
    const songs = await db.from("songs").select("id, name, recording, created_at").order("created_at", { ascending: false }).limit(100);
    const asked = await db.from("requests").select("recording, status").eq("owner", me).limit(200);
    const status = Object.fromEntries(asked.map((r: any) => [r.recording, r.status === "live" ? "live" : "asked"]));
    return json(songs.map((s: any) => ({ ...s, speaker: status[s.recording] ?? null })));
  }
  if (req.method !== "POST") return error("method not allowed", 405);
  const b = await body(req);
  const name = text(b.name, 60);
  if (!name) return error("give the song a name of at most 60 characters");
  const music = cleanMusic(b.music);
  if (!music) return error("add some notes or a beat first (at most 1,500 notes)");
  if (!isId(b.recording) || !(await db.from("recordings").select("id").eq("id", b.recording).eq("owner", me).single())) return error("upload the song's audio first");
  const [song] = await db.from("songs").insert({ name, music, recording: b.recording });
  return json({ id: song.id }, 201);
}
