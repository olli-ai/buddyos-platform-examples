# Music Studio

People make a song in the browser, then ask for it by voice: **"Play Dinosaur dance."** Works with any device that runs your BuddyOS voice assistant, such as a smart speaker or a robot. The device needs no new firmware.

Built on Coloa: plain HTML and JavaScript, TypeScript functions, Postgres with access rules. No AI and no music service: the browser makes the sound itself.

![The Music Studio page: a grid of notes, instruments, beats, and a list of saved songs](screenshot.png)

## How it works

```
browser                       this app (Coloa)                BuddyOS                     speaker
tap a song, press Save ─────▶ keeps notes and audio
                              owner approves ───────────────▶ keeps a copy, adds it to
                                                              the persona's content
                                                              "Play Dinosaur dance" ◀──── voice call
                                                              finds it, streams it ─────▶ plays it
```

1. `public/music/` turns the notes into an audio file in the browser (`renderSong`).
2. The page uploads the file to this app. It's private to the person who made it.
3. When the studio's owner approves a song, `functions/speaker/[id].ts` gives it to BuddyOS as an episode of the persona's collection "Music Studio songs".
4. On the speaker, the assistant searches that collection and streams the song down the same voice call it talks on.

The assistant can also ask this app directly, with the tools in `functions/mcp.ts`: see [Let the assistant use this app](#let-the-assistant-use-this-app).

## Connect it to your voice assistant

You need a BuddyOS Platform organization, an application, and a persona your speaker already uses. An organization **owner** should do this setup: only owners can create API keys, add secrets and put an app live.

Install the `coloa` command and sign in first: [Web apps guide](https://www.staging.platform.buddyos.ai/docs/web-apps).

1. **Tell the persona about the songs.** In the console, add this to its prompt:

   > People make songs in our Music Studio. When someone asks for a song by name, play it with your content. If you can't find it, say so and offer to list the songs you have.

2. **Create two keys** in the console:

   | Secret | Where | What it allows |
   |---|---|---|
   | `BUDDYOS_MCP_KEY` (`bomk_…`) | Build › AI agents (MCP) | Personas: read. Content: write |
   | `BUDDYOS_API_KEY` (`bos_…`) | the application's API keys | `sessions:write`, only for the test call on the page |

   Choose **A web app** under "What is it for?" on both forms: it picks these permissions for you.

3. **For the test call**, allow the `web` client type and add the app's addresses to the application's allowed origins: `https://<app>.coloa.olli-ai.com` and `https://<app>--main.coloa.olli-ai.com`.
4. Choose your app's name in `coloa.yaml`, then:

   ```bash
   coloa push
   coloa remote secret BUDDYOS_MCP_KEY --host staging.api.platform.buddyos.ai   # asks for the key
   coloa remote secret BUDDYOS_API_KEY --host staging.api.platform.buddyos.ai
   ```

5. Open the preview, create an account and choose your speaker's persona. **The first person to do this owns the studio**, so do it before you share the address. A preview has its own database: do it again on the live address.
6. Make a song, press **Put on speaker**, then **Approve**. Say "Play" and its name, first with **Try it by voice** on the page, then on your speaker.
7. `coloa remote promote main` puts it live.

## Let the assistant use this app

`functions/mcp.ts` gives the assistant two tools: `list_songs` and `play_song`. With them it asks this app for the songs, instead of searching the persona's content. If your persona has an **Apps** tab in the console:

1. Open **Apps**, choose **Connect an app**, then this app and its **live** version. A preview has its own songs.
2. Switch on `list_songs` and `play_song`.
3. In the persona's prompt, replace "with your content" with "with play_song".
4. Start a new call and say "Play" and a song's name. **History** in the same tab shows each time the assistant used a tool.

Songs still need the owner's **Approve** first. Only BuddyOS can call `/api/mcp`: Coloa answers 404 to everyone else, so opening it in a browser shows an error even when it works.

To add a tool, describe it in `TOOLS` and answer it in `tools/call`, push, then choose **Check for changes** in the **Apps** tab. `auth.device` says which speaker is asking, and `schema.coloa` decides what it may see.

## If the speaker doesn't play it

| What happens | Check |
|---|---|
| "I don't have that song" | Is it **Ready to play** in the studio? Does the speaker use the persona you chose? |
| It talks about the song but plays nothing | The persona's language model must support tools. Gemini personas can't play content yet |
| It plays something else | Use a more distinct name. If the persona also has the Music plugin, it may search there: turn that off or name the studio in the prompt |
| Approve fails | The message comes from BuddyOS. The MCP key needs **Content: write**, and its member must be an owner or developer of the organization |
| "BuddyOS didn't accept the key" | Add the key again with `coloa remote secret`, with the `--host` shown above |
| "This app has no tools for the voice assistant yet" | Push the app with `functions/mcp.ts`, put it live, and connect that version |

## Good to know

- **Every speaker with this persona can play an approved song.** That's why the owner approves each one. Songs for one family only need a persona of their own.
- BuddyOS keeps its own copy, so what was approved can't change afterwards. Deleting a song also takes it off the speaker.
- BuddyOS downloads the audio from this app, so the file is public for those few seconds, at an address nobody can guess.
- Songs are up to 90 seconds and instrumental. A collection holds 200 songs.
- Playing songs and test calls use your voice minutes. Each person can start 10 test calls a day.

## Make it yours

Copy the folder and tell your coding agent what to change. For example:

> Read README.md. Change this into a doorbell studio: 4-second jingles, our brand colours, and one jingle live at a time. Run `coloa check` after each change and give me the preview address.

| Path | What |
|---|---|
| `lib/buddyos.ts` | Calls BuddyOS. Reuse it to give the assistant stories, tips or recordings |
| `functions/speaker/[id].ts` | Puts a song on the speaker, and takes it off |
| `functions/mcp.ts` | The assistant's tools: list the songs, play one |
| `functions/` | `/api/me`, `/api/studio`, `/api/songs`, `/api/speaker`, `/api/voice-session` |
| `schema.coloa` | Tables, files and access rules |
| `public/music/` | The song format, the instruments, and the audio file |
| `public/voice.js` | One voice call, over WebRTC |
| `public/app.js`, `index.html`, `style.css` | The page |
