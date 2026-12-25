import { error, json, requireUser, studio } from "../lib/http";

const CALLS_PER_DAY = 10; // per person: voice minutes are charged to your organization

// POST /api/voice-session → { url }: a single-use address for one test call with the speaker's
// persona. A real speaker doesn't need this: it calls BuddyOS itself.
export default async function (req: ColoaRequest) {
  const me = requireUser();
  if (me instanceof Response) return me;
  if (req.method !== "POST") return error("method not allowed", 405);
  const s = await studio();
  if (!s) return error("the studio isn't set up yet", 409);
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const recent = await db.from("calls").select("id").eq("owner", me).gte("created_at", dayAgo).limit(CALLS_PER_DAY);
  if (recent.length >= CALLS_PER_DAY) return error("You've reached today's call limit.", 429);
  await db.from("calls").insert({});

  const r = await fetch("https://staging.api.platform.buddyos.ai/v1/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.BUDDYOS_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ end_user_id: me, device_id: "studio-page", client_type: "web", ...(s.persona_code && { persona_code: s.persona_code }) }),
  });
  const answer: any = await r.json().catch(() => null);
  const url = answer?.data?.signalling?.url;
  if (!r.ok || !url) {
    console.log("BuddyOS refused the call", r.status, answer?.message ?? "");
    return error("The voice assistant is unavailable right now.", 502);
  }
  return json({ url });
}
