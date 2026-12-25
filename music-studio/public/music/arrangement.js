/*
 * What a song is: notes, sounds and beats, not a recording, so it can always be changed.
 *
 * One object describes a whole song, whoever wrote it: a person tapping the grid, or a
 * program. Every time is in BEATS from the start of the song,
 * so the tempo is one number.
 *
 *   { v: 1, bpm: 100, beats: 32,
 *     tracks: [{ instrument: 'organ', volume: 0.8, notes: [{ t: 0, d: 1, p: 'C4' }] }],
 *     hits:   [{ t: 0, s: 'kick' }],
 *     loops:  [{ id: 'beat_pop', from: 0, to: 16 }] }
 */
export const BPM_MIN = 60;
export const BPM_MAX = 180;
export const BPM_DEFAULT = 100;
export const MAX_SECONDS = 90;
export const MAX_TRACKS = 6;
export const MAX_NOTES = 1500;
export const MAX_HITS = 1200;
export const MAX_LOOPS = 24;
/** The finest step a time is stored at: a sixteenth of a beat. */
export const STEP = 0.0625;
export const INSTRUMENTS = ['organ', 'piano', 'strings', 'flute', 'bell', 'guitar', 'synth', 'bass'];
export const SOUNDS = ['kick', 'snare', 'hat', 'clap', 'tom', 'crash', 'cowbell', 'shaker',
    'scratch', 'laser', 'zap', 'whoosh'];
export const LOOPS = ['beat_pop', 'beat_rock', 'beat_hiphop', 'beat_dance', 'beat_latin', 'beat_lullaby'];
/**
 * One bar of each loop: sixteen steps (four to a beat), `x` plays the sound. A loop is in
 * step with the SONG, not with the moment it was switched on: step n of the bar always
 * falls on the same beats, so two loops started at different times stay together.
 */
export const LOOP_PATTERNS = {
    beat_pop: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    beat_rock: { kick: 'x..x....x.x.....', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.x.', crash: 'x...............' },
    beat_hiphop: { kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.xxx.x.' },
    beat_dance: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.' },
    beat_latin: { kick: 'x.....x.x.....x.', cowbell: 'x..x..x...x.x...', shaker: 'x.xxx.xxx.xxx.xx' },
    beat_lullaby: { shaker: 'x.......x.......', hat: '....x.......x...' },
};
export function emptyArrangement(bpm = BPM_DEFAULT) {
    return { v: 1, bpm, beats: 0, tracks: [], hits: [], loops: [] };
}
export function isEmpty(a) {
    return !a || (!a.tracks.some((t) => t.notes.length) && !a.hits.length && !a.loops.length);
}
/** How many beats fit in the longest song at this tempo. */
export function maxBeats(bpm) {
    return MAX_SECONDS * bpm / 60;
}
export function snap(n) {
    return Math.round(Math.round(n / STEP) * STEP * 10000) / 10000;
}
export function secondsOf(a) {
    return a.beats * 60 / a.bpm;
}
export function noteCount(a) {
    return a.tracks.reduce((n, t) => n + t.notes.length, 0);
}
const SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** MIDI number of a pitch like `C4` or `F#3` (C4 = 60), or NaN. */
export function midiOf(pitch) {
    const m = /^([A-G])(#?)([1-7])$/.exec(pitch);
    if (!m)
        return NaN;
    return 12 * (Number(m[3]) + 1) + SEMITONE[m[1]] + (m[2] ? 1 : 0);
}
export function pitchOf(midi) {
    return NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}
/** Equal temperament, A4 = 440 Hz. */
export function frequencyOf(pitch) {
    return 440 * Math.pow(2, (midiOf(pitch) - 69) / 12);
}
/** The end of everything in the song, in beats, rounded up to a whole beat. */
export function measure(a) {
    let end = 0;
    for (const t of a.tracks)
        for (const n of t.notes)
            end = Math.max(end, n.t + n.d);
    for (const h of a.hits)
        end = Math.max(end, h.t + 0.5);
    for (const l of a.loops)
        end = Math.max(end, l.to);
    return Math.min(maxBeats(a.bpm), Math.ceil(end - 1e-9));
}
/**
 * Tidy an arrangement into its stored form: times snapped, events sorted, empty tracks
 * dropped, anything past the longest song cut, `beats` recomputed. Lenient: an event it does not understand is dropped.
 */
export function tidy(raw) {
    const bpm = Math.round(Math.min(BPM_MAX, Math.max(BPM_MIN, Number(raw?.bpm) || BPM_DEFAULT)));
    const limit = maxBeats(bpm);
    const tracks = [];
    for (const tr of Array.isArray(raw?.tracks) ? raw.tracks : []) {
        if (!INSTRUMENTS.includes(tr?.instrument))
            continue;
        const notes = [];
        for (const n of Array.isArray(tr.notes) ? tr.notes : []) {
            const t = snap(Math.max(0, Number(n?.t)));
            let d = snap(Math.min(16, Math.max(STEP, Number(n?.d) || 1)));
            if (!Number.isFinite(t) || t >= limit || Number.isNaN(midiOf(String(n?.p))))
                continue;
            d = Math.max(STEP, snap(Math.min(d, limit - t)));
            const note = { t, d, p: String(n.p) };
            if (n.v != null && Number.isFinite(Number(n.v)))
                note.v = Math.round(Math.min(1, Math.max(0.05, Number(n.v))) * 100) / 100;
            notes.push(note);
        }
        if (!notes.length)
            continue;
        notes.sort((a, b) => a.t - b.t || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0));
        const volume = Number.isFinite(Number(tr.volume)) ? Math.min(1, Math.max(0, Number(tr.volume))) : 0.8;
        tracks.push({ instrument: tr.instrument, volume: Math.round(volume * 100) / 100, notes });
    }
    const hits = [];
    for (const h of Array.isArray(raw?.hits) ? raw.hits : []) {
        const t = snap(Math.max(0, Number(h?.t)));
        if (!Number.isFinite(t) || t >= limit || !SOUNDS.includes(h?.s))
            continue;
        hits.push({ t, s: h.s });
    }
    hits.sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
    const loops = [];
    for (const l of Array.isArray(raw?.loops) ? raw.loops : []) {
        const from = snap(Math.max(0, Number(l?.from) || 0));
        const to = snap(Math.min(limit, Number(l?.to)));
        if (!LOOPS.includes(l?.id) || !Number.isFinite(to) || to <= from)
            continue;
        loops.push({ id: l.id, from, to });
    }
    loops.sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const out = { v: 1, bpm, beats: 0, tracks: tracks.slice(0, MAX_TRACKS), hits: hits.slice(0, MAX_HITS), loops: loops.slice(0, MAX_LOOPS) };
    out.beats = measure(out);
    return out;
}
/** The single sounds a stretch of a loop plays, as hits. `from`/`to` in beats. */
export function loopHits(id, from, to) {
    const out = [];
    const pattern = LOOP_PATTERNS[id];
    if (!pattern)
        return out;
    for (let step = Math.ceil(from * 4 - 1e-9); step / 4 < to - 1e-9; step++) {
        const at = ((step % 16) + 16) % 16;
        for (const sound of Object.keys(pattern)) {
            if (pattern[sound][at] === 'x')
                out.push({ t: step / 4, s: sound });
        }
    }
    return out;
}
/** Loops are quieter than a pad hit by hand, so a beat sits under the playing. */
export const LOOP_GAIN = 0.7;
/** Everything the song plays, loops unrolled, in time order. Times still in beats. */
export function playEvents(a) {
    const out = [];
    for (const tr of a.tracks) {
        for (const n of tr.notes) {
            out.push({ t: n.t, kind: 'note', instrument: tr.instrument, p: n.p, d: n.d, gain: tr.volume * (n.v ?? 0.8) });
        }
    }
    for (const h of a.hits)
        out.push({ t: h.t, kind: 'hit', s: h.s, gain: 1 });
    for (const l of a.loops)
        for (const h of loopHits(l.id, l.from, l.to))
            out.push({ t: h.t, kind: 'hit', s: h.s, gain: LOOP_GAIN });
    out.sort((x, y) => x.t - y.t);
    return out;
}
/**
 * Lay a take over a song: the notes join the track of the same instrument (or start one),
 * hits and loops are added. Returns a new, tidied arrangement.
 */
export function merge(base, take) {
    const tracks = base.tracks.map((t) => ({ ...t, notes: [...t.notes] }));
    for (const tr of take.tracks) {
        const into = tracks.find((t) => t.instrument === tr.instrument);
        if (into)
            into.notes.push(...tr.notes);
        else if (tracks.length < MAX_TRACKS)
            tracks.push({ ...tr, notes: [...tr.notes] });
    }
    return tidy({ bpm: base.bpm, tracks, hits: [...base.hits, ...take.hits], loops: [...base.loops, ...take.loops] });
}
/** Why this song cannot be saved, as a key the page has a sentence for, or ''. */
export function overLimit(a) {
    if (noteCount(a) > MAX_NOTES)
        return 'notes';
    if (a.hits.length > MAX_HITS)
        return 'hits';
    if (a.loops.length > MAX_LOOPS)
        return 'loops';
    return '';
}
