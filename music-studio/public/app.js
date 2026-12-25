import { startCall } from "/voice.js";
import { frequencyOf, isEmpty, midiOf, pitchOf, secondsOf, tidy } from "/music/arrangement.js";
import { renderSong, schedule } from "/music/render.js";
import { createMaster, playNote } from "/music/synth.js";

const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);

// ---- the song ------------------------------------------------------------------------

// Ten notes that sound good together (a pentatonic scale), highest first; 32 steps, two to a beat.
const ROWS = ["A5", "G5", "E5", "D5", "C5", "A4", "G4", "E4", "D4", "C4"];
const STEPS = 32, STEP_BEATS = 0.5, BEATS = STEPS * STEP_BEATS;
const INSTRUMENTS = { piano: "Piano", bell: "Bells", flute: "Flute", guitar: "Guitar", synth: "Synth", bass: "Bass" };
const BEAT_NAMES = { "": "None", beat_pop: "Pop", beat_rock: "Rock", beat_hiphop: "Hip hop", beat_dance: "Dance", beat_latin: "Latin", beat_lullaby: "Lullaby" };
const pitchFor = (instrument, row) => (instrument === "bass" ? pitchOf(midiOf(ROWS[row]) - 24) : ROWS[row]);

let instrument = "piano";
let notes = {}; // instrument → Set of "row:step"

function song() {
  const repeat = Number($("repeat").value);
  const tracks = Object.entries(notes).map(([name, cells]) => ({
    instrument: name, volume: name === "bass" ? 0.9 : 0.8,
    notes: [...cells].flatMap((c) => {
      const [row, step] = c.split(":").map(Number);
      return Array.from({ length: repeat }, (_, i) => ({ t: i * BEATS + step * STEP_BEATS, d: STEP_BEATS, p: pitchFor(name, row) }));
    }),
  }));
  const loops = $("beat").value ? [{ id: $("beat").value, from: 0, to: BEATS * repeat }] : [];
  return tidy({ bpm: Number($("speed").value), tracks, loops });
}
function openSong(music) {
  stop();
  notes = {};
  let last = 0;
  for (const t of music.tracks) for (const n of t.notes) {
    last = Math.max(last, n.t);
    const row = ROWS.findIndex((_, r) => pitchFor(t.instrument, r) === n.p);
    if (row >= 0 && n.t < BEATS && INSTRUMENTS[t.instrument]) (notes[t.instrument] ??= new Set()).add(`${row}:${n.t / STEP_BEATS}`);
  }
  for (const l of music.loops) last = Math.max(last, l.to - 1);
  $("speed").value = music.bpm;
  $("beat").value = music.loops[0]?.id ?? "";
  $("repeat").value = last >= BEATS * 2 ? "4" : last >= BEATS ? "2" : "1";
  instrument = music.tracks[0]?.instrument ?? "piano";
  draw();
}

const cells = [];
for (const [r, pitch] of ROWS.entries()) for (let s = 0; s < STEPS; s++) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = s % 8 < 4 ? "cell" : "cell alt";
  b.setAttribute("aria-label", `${pitch}, step ${s + 1}`);
  b.dataset.cell = `${r}:${s}`;
  b.dataset.step = s;
  cells.push(b);
}
$("grid").append(...cells);
$("instruments").append(...Object.entries(INSTRUMENTS).map(([id, name]) => {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = name; b.dataset.id = id; b.className = `ins ${id}`;
  b.addEventListener("click", () => { instrument = id; draw(); });
  return b;
}));
$("beat").append(...Object.entries(BEAT_NAMES).map(([id, name]) => new Option(name, id, false, id === "beat_pop")));

function draw() {
  for (const b of $("instruments").children) b.setAttribute("aria-pressed", b.dataset.id === instrument);
  for (const b of cells) {
    const mine = notes[instrument]?.has(b.dataset.cell);
    const other = !mine && Object.keys(notes).find((i) => notes[i].has(b.dataset.cell));
    b.setAttribute("aria-pressed", !!mine);
    b.dataset.ins = mine ? instrument : other || "";
    b.classList.toggle("other", !!other);
  }
}
$("grid").addEventListener("click", (e) => {
  const cell = e.target.dataset.cell;
  if (!cell) return;
  const mine = (notes[instrument] ??= new Set());
  if (!mine.delete(cell)) {
    mine.add(cell);
    if (!player) {
      const ctx = (preview ??= new AudioContext());
      playNote(ctx, ctx.destination, instrument, frequencyOf(pitchFor(instrument, Number(cell.split(":")[0]))), 0.7, ctx.currentTime, 0.3);
    }
  }
  draw();
});
$("clear").addEventListener("click", () => { stop(); notes = {}; draw(); });
$("surprise").addEventListener("click", () => {
  stop();
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const lead = pick(["piano", "bell", "flute", "synth"]);
  notes = { [lead]: new Set(), bass: new Set() };
  let row = 4;
  for (let s = 0; s < STEPS; s++) if (s % 2 === 0 ? Math.random() < 0.85 : Math.random() < 0.3) {
    row = Math.min(9, Math.max(0, row + pick([-2, -1, -1, 0, 1, 1, 2])));
    notes[lead].add(`${row}:${s}`);
  }
  for (let s = 0; s < STEPS; s += 4) notes.bass.add(`${pick([9, 9, 6, 5])}:${s}`);
  $("beat").value = pick(["beat_pop", "beat_dance", "beat_hiphop", "beat_latin"]);
  instrument = lead;
  draw();
  play();
});

let preview, player;
function stop() {
  if (!player) return;
  player.close();
  player = null;
  $("play").textContent = "Play";
  cells.forEach((b) => b.classList.remove("now"));
}
function play() {
  const music = song();
  if (isEmpty(music)) return notice("Tap some squares first, or press Surprise me.");
  notice();
  const ctx = (player = new AudioContext());
  const start = ctx.currentTime + 0.1;
  schedule(ctx, createMaster(ctx, ctx.destination).input, music, start);
  $("play").textContent = "Stop";
  const follow = () => {
    if (player !== ctx) return;
    const beat = ((ctx.currentTime - start) * music.bpm) / 60;
    if (ctx.currentTime - start > secondsOf(music) + 0.8) return stop();
    const step = beat < 0 || beat >= music.beats ? -1 : Math.floor((beat % BEATS) / STEP_BEATS);
    for (const b of cells) b.classList.toggle("now", Number(b.dataset.step) === step);
    requestAnimationFrame(follow);
  };
  follow();
}
$("play").addEventListener("click", () => (player ? stop() : play()));
// The song being heard no longer matches: stop rather than play the old one.
for (const id of ["beat", "speed", "repeat"]) $(id).addEventListener("change", stop);

// ---- the app -------------------------------------------------------------------------

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(typeof data.error === "string" && r.status !== 500 ? data.error : "Something went wrong. Please try again."), { status: r.status });
  return data;
}
function notice(message) {
  $("notice").textContent = message || "";
  show("notice", !!message);
}
/** Run `work` with its button switched off, and show what went wrong. */
async function attempt(button, work) {
  notice();
  if (button) button.disabled = true;
  try { await work(); } catch (e) { notice(e.message); }
  if (button) button.disabled = false;
}
function onSubmit(id, work) {
  $(id).addEventListener("submit", (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.target));
    attempt(e.submitter, () => work(values, e.target, e.submitter));
  });
}
// Text is always set as text, never as HTML: other people write it.
function row(name, tag, ...buttons) {
  const li = document.createElement("li"), title = document.createElement("span"), side = document.createElement("span");
  title.textContent = name;
  title.className = "grow";
  side.className = "actions";
  if (tag) side.append(Object.assign(document.createElement("span"), { textContent: tag, className: "tag" }));
  for (const [label, work] of buttons) {
    const b = Object.assign(document.createElement("button"), { textContent: label, className: "quiet small" });
    b.addEventListener("click", () => attempt(b, () => work(b)));
    side.append(b);
  }
  li.append(title, side);
  return li;
}
const fill = (id, rows, empty) => $(id).replaceChildren(...(rows.length ? rows : [row(empty)]));

let me, listening;
function listen(recording) {
  listening?.pause();
  listening = new Audio(`/_coloa/files/recordings/${recording}`);
  return listening.play();
}

async function load() {
  me = await api("/api/me").catch((e) => {
    if (e.status === 401) return null;
    throw e;
  });
  show("who", me);
  show("signin", !me);
  show("save-form", me);
  show("signed", me);
  show("setup", me && !me.studio);
  show("boss", me?.boss);
  show("try", me?.studio);
  if (!me) return;
  $("email").textContent = me.email ?? "";
  if (me.studio) $("brand").textContent = document.title = me.studio.name;
  await Promise.all([loadSongs(), me.boss && loadRequests(), !me.studio && loadPersonas()]);
}
async function loadPersonas() {
  const personas = await api("/api/studio");
  $("setup-form").persona.replaceChildren(...personas.map((p) => new Option(p.name, p.id)));
  if (!personas.length) throw new Error("Create a persona in the BuddyOS Platform console first.");
}
async function loadSongs() {
  const songs = await api("/api/songs");
  fill("songs", songs.map((s) => row(s.name, { live: "On the speaker", asked: "Waiting for approval" }[s.speaker],
    ["Listen", () => listen(s.recording)],
    ["Open", async () => { openSong((await api(`/api/songs/${s.id}`)).music); $("maker").scrollIntoView({ behavior: "smooth" }); }],
    ...(me.studio && !s.speaker ? [["Put on speaker", async () => {
      await api("/api/speaker", "POST", { song: s.id });
      await Promise.all([loadSongs(), me.boss && loadRequests()]);
    }]] : []),
    ["Delete", async () => {
      if (!confirm(`Delete “${s.name}”?${s.speaker === "live" ? " The speaker won't play it any more." : ""}`)) return;
      await api(`/api/songs/${s.id}`, "DELETE");
      await api(`/_coloa/files/recordings/${s.recording}`, "DELETE");
      await Promise.all([loadSongs(), me.boss && loadRequests()]);
    }])), "No songs yet. Make one above.");
}
async function loadRequests() {
  const list = await api("/api/speaker");
  fill("requests", list.map((r) => row(r.name, r.status === "live" ? "Ready to play" : "Waiting for you",
    ["Listen", () => listen(r.recording)],
    ...(r.status === "live" ? [] : [["Approve", async (b) => {
      b.textContent = "Sending…";
      try {
        await api(`/api/speaker/${r.id}`, "POST", { step: "upload" });
        await api(`/api/speaker/${r.id}`, "POST", { step: "publish" });
      } finally { b.textContent = "Approve"; }
      await Promise.all([loadRequests(), loadSongs()]);
    }]]),
    [r.status === "live" ? "Take off" : "Decline", async () => {
      await api(`/api/speaker/${r.id}`, "DELETE");
      await Promise.all([loadRequests(), loadSongs()]);
    }])), "Nothing yet. Save a song and press “Put on speaker”.");
}

onSubmit("auth-form", async (values, form, button) => {
  await api(`/auth/${button.value}`, "POST", values);
  form.reset();
  await load();
});
$("logout").addEventListener("click", (e) => attempt(e.target, async () => { await api("/auth/logout", "POST"); await load(); }));
onSubmit("setup-form", async (values) => { await api("/api/studio", "POST", values); await load(); });
onSubmit("save-form", async ({ name }, form) => {
  const music = song();
  if (isEmpty(music)) throw new Error("Tap some squares first, or press Surprise me.");
  const { blob, contentType } = await renderSong(music); // the notes become an audio file, here in the browser
  const up = await fetch("/_coloa/files/recordings?name=song", { method: "POST", headers: { "content-type": contentType }, body: blob });
  if (!up.ok) throw new Error("We couldn't save the audio. Please try again.");
  const { file } = await up.json();
  await api("/api/songs", "POST", { name, music, recording: file.id }).catch(async (e) => {
    await api(`/_coloa/files/recordings/${file.id}`, "DELETE").catch(() => {});
    throw e;
  });
  form.reset();
  await loadSongs();
});

// A test call from the page. A real speaker calls BuddyOS by itself.
let hangUp;
$("talk").addEventListener("click", () => {
  if (hangUp) return hangUp();
  attempt($("talk"), async () => {
    stop();
    listening?.pause();
    $("transcript").replaceChildren();
    let ended = false;
    const end = await startCall(async () => (await api("/api/voice-session", "POST")).url, {
      status: (text) => ($("call-status").textContent = text),
      said: (who, text, isNew) => {
        if (isNew) $("transcript").append(Object.assign(document.createElement("li"), { className: who }));
        $("transcript").lastElementChild.textContent += text;
      },
      end: (message) => {
        ended = true;
        hangUp = null;
        $("talk").textContent = "Start talking";
        $("call-status").textContent = message ?? "Call ended.";
      },
    });
    if (ended) return;
    hangUp = end;
    $("talk").textContent = "End call";
  });
});

draw();
attempt(null, load);
