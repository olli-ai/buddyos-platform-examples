// What the server accepts as a song's notes. The page may send anything, so only known
// fields with sensible values are kept. The format is explained in public/music/arrangement.js.
const INSTRUMENTS = ["organ", "piano", "strings", "flute", "bell", "guitar", "synth", "bass"];
const BEATS = ["beat_pop", "beat_rock", "beat_hiphop", "beat_dance", "beat_latin", "beat_lullaby"];
const MAX_NOTES = 1500;

const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const within = (v: unknown, min: number, max: number) => typeof v === "number" && v >= min && v <= max;

/** The song with only what we know, or null when there is nothing to play or too much of it. */
export function cleanMusic(raw: any) {
  if (!within(raw?.bpm, 60, 180)) return null;
  const longest = (90 * raw.bpm) / 60; // 90 seconds, in beats
  const tracks = list(raw.tracks)
    .slice(0, 6)
    .filter((t) => INSTRUMENTS.includes(t?.instrument))
    .map((t) => ({
      instrument: t.instrument,
      volume: within(t.volume, 0, 1) ? t.volume : 0.8,
      notes: list(t.notes)
        .filter((n) => within(n?.t, 0, longest) && within(n.d, 0.05, 16) && /^[A-G]#?[1-7]$/.test(n.p))
        .map((n) => ({ t: n.t, d: n.d, p: n.p })),
    }))
    .filter((t) => t.notes.length);
  const loops = list(raw.loops)
    .slice(0, 24)
    .filter((l) => BEATS.includes(l?.id) && within(l.from, 0, longest) && within(l.to, 0, longest) && l.to > l.from)
    .map((l) => ({ id: l.id, from: l.from, to: l.to }));
  const count = tracks.reduce((n, t) => n + t.notes.length, 0);
  if (count > MAX_NOTES || (!count && !loops.length)) return null;
  const beats = Math.max(...tracks.flatMap((t) => t.notes.map((n) => n.t + n.d)), ...loops.map((l) => l.to));
  return { v: 1, bpm: raw.bpm, beats: Math.ceil(beats), tracks, hits: [], loops };
}
