import { isId } from "../lib/http";

// The voice assistant's tools, over MCP (2026-07-28). Connect this app to a persona in the
// BuddyOS console, and its speakers can use them. Coloa lets only BuddyOS call /api/mcp and
// says which speaker is asking (`auth.device`); schema.coloa decides which songs it may see.
const TOOLS = [
  {
    name: "list_songs",
    description: "List the songs people made in Music Studio that can be played.",
    inputSchema: { type: "object", additionalProperties: false },
  },
  {
    name: "play_song",
    description: "Play a song made in Music Studio, by its name.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The song's name" } }, required: ["name"] },
  },
];
const VERSION = "2026-07-28";

export default async function (req: ColoaRequest) {
  if (req.method !== "POST") return Response.json({ error: "use POST" }, { status: 405 });
  const { id = null, method, params } = (await req.json().catch(() => null)) ?? {};
  const result = (r: object) => Response.json({ jsonrpc: "2.0", id, result: { resultType: "complete", ...r } });
  const failed = (code: number, message: string, status = 400, data?: object) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message, data } }, { status });

  const version = params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (version !== VERSION) return failed(-32022, "Unsupported protocol version", 400, { supported: [VERSION], requested: version ?? null });
  switch (method) {
    case "server/discover":
      return result({ supportedVersions: [VERSION], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    case "tools/list":
      return result({ tools: TOOLS, ttlMs: 0, cacheScope: "private" });
    case "tools/call":
      if (params.name === "list_songs") return result(await listSongs());
      if (params.name === "play_song") return result(await playSong(req, params.arguments?.name));
      return failed(-32602, `Unknown tool: ${params.name}`);
    default:
      return failed(-32601, "Method not found", 404);
  }
}

const say = (text: string) => ({ content: [{ type: "text", text }] });
const songs = () => db.from("requests").select("name, recording").eq("status", "live").order("name").limit(200);
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

async function listSongs() {
  const all = await songs();
  if (!all.length) return say("There are no songs yet.");
  const more = all.length > 10 ? `, and ${all.length - 10} more` : "";
  return say(`Songs: ${all.slice(0, 10).map((s) => s.name).join(", ")}${more}.`);
}

async function playSong(req: ColoaRequest, wanted: unknown) {
  const name = typeof wanted === "string" ? plain(wanted) : "";
  if (!name) return say("Ask which song to play.");
  const all = await songs();
  const exact = all.filter((s) => plain(s.name) === name);
  const found = exact.length ? exact : all.filter((s) => plain(s.name).includes(name) || name.includes(plain(s.name)));
  if (!found.length) return say(`There is no song called "${wanted}". Offer to list the songs.`);
  if (found.length > 1) return say(`Several songs match: ${found.slice(0, 5).map((s) => s.name).join(", ")}. Ask which one.`);
  const song = found[0];
  if (!isId(song.recording)) return { ...say("That song can't be played."), isError: true };
  return {
    content: [
      { type: "text", text: `Here is ${song.name}!` },
      // BuddyOS downloads this as the same speaker, so the file stays private.
      { type: "resource_link", uri: `https://${req.headers.host}/_coloa/files/recordings/${song.recording}`, name: song.name },
    ],
  };
}
