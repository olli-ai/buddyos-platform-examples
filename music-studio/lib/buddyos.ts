// Calls one tool of your organization's BuddyOS MCP server. The key is a secret of this app:
// this code only sees a placeholder, and Coloa adds the real key on the way out.
export class BuddyOSError extends Error {}

/** The tool's results: one item per row for a list, a single item otherwise. */
export async function buddyos(tool: string, args: object = {}): Promise<any[]> {
  const r = await fetch("https://staging.api.platform.buddyos.ai/mcp/org/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.BUDDYOS_MCP_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  const answer = await r.text();
  if (!r.ok) {
    console.log("BuddyOS refused", tool, r.status);
    throw new BuddyOSError(r.status === 401 ? "BuddyOS didn't accept the key. Check BUDDYOS_MCP_KEY." : "BuddyOS isn't available right now. Please try again.");
  }
  // The answer is a stream of events with one message in it: "data: {…}".
  const line = answer.split("\n").find((l) => l.startsWith("data:"));
  const message = JSON.parse(line ? line.slice(5) : answer);
  const texts: string[] = (message.result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text);
  if (message.error || message.result?.isError) {
    const why = message.error?.message ?? texts[0] ?? "";
    console.log("BuddyOS tool failed", tool, why);
    throw new BuddyOSError(why.replace(/^Error executing tool \w+: /, "") || "BuddyOS couldn't do that.");
  }
  // A list comes either as one text per row or as one text with the whole list.
  return texts.map((t) => JSON.parse(t)).flat();
}
