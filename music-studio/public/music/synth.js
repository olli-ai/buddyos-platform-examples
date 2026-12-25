const noiseCache = new WeakMap();
/** Two seconds of white noise, the same every time, so a render is repeatable. */
function noise(ctx) {
    let buf = noiseCache.get(ctx);
    if (buf)
        return buf;
    buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        data[i] = (seed >>> 8) / 0x800000 - 1;
    }
    noiseCache.set(ctx, buf);
    return buf;
}
const SHAPES = {
    // Drawbars: the fundamental, the octave, the twelfth, two octaves, and a little of the sixth harmonic.
    organ: { osc: [['sine', 1, 1], ['sine', 2, 0.55], ['sine', 3, 0.32], ['sine', 4, 0.22], ['sine', 6, 0.1]], attack: 0.012, decay: 0, sustain: 1, release: 0.07, vibrato: [6, 3], level: 0.2 },
    piano: { osc: [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]], attack: 0.004, decay: 1.1, sustain: 0, release: 0.18, filter: [5200, 1400, 0.5], level: 0.34 },
    strings: { osc: [['sawtooth', 1, 0.5, -7], ['sawtooth', 1, 0.5, 7], ['sawtooth', 0.5, 0.25]], attack: 0.16, decay: 0, sustain: 1, release: 0.32, filter: [1900, 1900], vibrato: [5, 5], level: 0.2 },
    flute: { osc: [['sine', 1, 1], ['triangle', 2, 0.12]], attack: 0.05, decay: 0, sustain: 1, release: 0.1, vibrato: [5.2, 9], level: 0.3 },
    guitar: { osc: [['sawtooth', 1, 0.7], ['triangle', 2, 0.25]], attack: 0.003, decay: 0.7, sustain: 0, release: 0.12, filter: [4200, 600, 0.22], level: 0.3 },
    synth: { osc: [['square', 1, 0.5], ['sawtooth', 1, 0.5, 9]], attack: 0.01, decay: 0, sustain: 1, release: 0.12, filter: [3600, 1500, 0.2], level: 0.16 },
    bass: { osc: [['triangle', 1, 1], ['sine', 0.5, 0.5], ['sawtooth', 1, 0.18]], attack: 0.006, decay: 1.6, sustain: 0.45, release: 0.09, filter: [900, 420, 0.12], level: 0.42 },
};
/**
 * Take `out` off the graph once every source feeding it has ended. A finished sound that
 * stays connected is still visited on every block (its gains have automation that never
 * formally ends), so a song's cost would grow with every note already played.
 */
function leaveWhenDone(sources, out) {
    let live = sources.length;
    for (const s of sources) {
        s.onended = () => { if (--live === 0) {
            try {
                out.disconnect();
            }
            catch { /* context closed */ }
        } };
    }
}
function releaseGain(ctx, dest, stops, tau) {
    const out = ctx.createGain();
    out.connect(dest);
    let released = false;
    return {
        node: out,
        voice: {
            release(at) {
                if (released)
                    return;
                released = true;
                const t = Math.max(at, ctx.currentTime);
                out.gain.setValueAtTime(1, t);
                out.gain.setTargetAtTime(0, t, tau / 3);
                for (const s of stops) {
                    try {
                        s.stop(t + tau * 2.5 + 0.05);
                    }
                    catch { /* already stopped */ }
                }
                if (stops.length)
                    leaveWhenDone(stops, out);
            },
        },
    };
}
function bell(ctx, dest, freq, gain, at) {
    // Two-operator FM: a modulator at a non-whole ratio gives the clang, and its depth
    // falls faster than the note does, so the ring ends pure.
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const depth = ctx.createGain();
    const env = ctx.createGain();
    carrier.frequency.value = freq;
    mod.frequency.value = freq * 3.5;
    depth.gain.setValueAtTime(freq * 2.2, at);
    depth.gain.setTargetAtTime(freq * 0.1, at, 0.25);
    mod.connect(depth).connect(carrier.frequency);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.3 * gain, at + 0.003);
    env.gain.setTargetAtTime(0, at + 0.003, 0.55);
    // A bell rings out by itself, so it is stopped here, once, and letting go only damps
    // it. (A source is given its stop time exactly once everywhere in this file: a second
    // stop() is not honoured the same way by every browser, and a source that never stops
    // stays on the graph and is paid for on every block rendered.)
    const { node, voice } = releaseGain(ctx, dest, [], 0.5);
    carrier.connect(env).connect(node);
    carrier.start(at);
    mod.start(at);
    carrier.stop(at + 2.6);
    mod.stop(at + 2.6);
    leaveWhenDone([carrier, mod], node);
    return voice;
}
/** Start one note. `gain` is 0..1 (track volume x how hard). Let it go with `release`. */
export function startNote(ctx, dest, instrument, freq, gain, at) {
    if (!(freq > 0) || !Number.isFinite(freq))
        return { release() { } };
    if (instrument === 'bell')
        return bell(ctx, dest, freq, gain, at);
    const shape = SHAPES[instrument];
    const env = ctx.createGain();
    const peak = shape.level * gain;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + shape.attack);
    if (shape.decay > 0)
        env.gain.setTargetAtTime(peak * shape.sustain, at + shape.attack, shape.decay / 3);
    const sources = [];
    let lfoGain = null;
    if (shape.vibrato) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = shape.vibrato[0];
        lfoGain = ctx.createGain();
        // Vibrato comes in after the note has started, as a player's does.
        lfoGain.gain.setValueAtTime(0, at);
        lfoGain.gain.linearRampToValueAtTime(shape.vibrato[1], at + 0.35);
        lfo.connect(lfoGain);
        lfo.start(at);
        sources.push(lfo);
    }
    const mix = ctx.createGain();
    for (const [type, ratio, level, detune] of shape.osc) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq * ratio;
        if (detune)
            osc.detune.value = detune;
        if (lfoGain)
            lfoGain.connect(osc.detune);
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g).connect(mix);
        osc.start(at);
        sources.push(osc);
    }
    let tail = mix;
    if (shape.filter) {
        const [from, to, time] = shape.filter;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        // Follow the pitch a little, so a high note is not duller than a low one.
        const track = Math.max(1, freq / 262);
        lp.frequency.setValueAtTime(Math.min(16000, from * Math.sqrt(track)), at);
        if (time)
            lp.frequency.setTargetAtTime(Math.min(16000, to * Math.sqrt(track)), at, time);
        mix.connect(lp);
        tail = lp;
    }
    const { node, voice } = releaseGain(ctx, dest, sources, shape.release);
    tail.connect(env).connect(node);
    // The sources are stopped by release(), which every caller reaches: a scheduled note
    // has a length, and a key under a finger is let go.
    return voice;
}
/** Play one note of a known length. */
export function playNote(ctx, dest, instrument, freq, gain, at, seconds) {
    startNote(ctx, dest, instrument, freq, gain, at).release(at + Math.max(0.03, seconds));
}
/** The sources of the hit being built, so playSound can take it off the graph when they end. */
let building = null;
function burst(ctx, dest, at, seconds, level, filter, attack = 0.001) {
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter[0];
    f.frequency.setValueAtTime(filter[1], at);
    if (filter[2])
        f.Q.value = filter[2];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.setTargetAtTime(0, at + attack, seconds / 4);
    src.connect(f).connect(g).connect(dest);
    // Start somewhere different in the noise each time, so repeated hits are not identical.
    src.start(at, (at * 7.31) % 1.5);
    src.stop(at + attack + seconds * 1.6 + 0.05);
    building?.push(src);
    return f;
}
function tone(ctx, dest, at, type, from, to, sweep, seconds, level) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + sweep);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.002);
    g.gain.setTargetAtTime(0, at + 0.002, seconds / 4);
    osc.connect(g).connect(dest);
    osc.start(at);
    osc.stop(at + seconds * 1.6 + 0.05);
    building?.push(osc);
}
/** Play one drum or effect. `gain` is 0..1. */
export function playSound(ctx, dest, sound, gain, at) {
    const out = ctx.createGain();
    out.gain.value = gain;
    out.connect(dest);
    const sources = [];
    building = sources;
    try {
        build(ctx, out, sound, at);
    }
    finally {
        building = null;
    }
    leaveWhenDone(sources, out);
}
function build(ctx, out, sound, at) {
    switch (sound) {
        case 'kick':
            tone(ctx, out, at, 'sine', 150, 42, 0.11, 0.32, 0.95);
            burst(ctx, out, at, 0.02, 0.2, ['lowpass', 1200]);
            break;
        case 'snare':
            tone(ctx, out, at, 'triangle', 220, 150, 0.05, 0.1, 0.45);
            burst(ctx, out, at, 0.17, 0.55, ['highpass', 1700]);
            break;
        case 'hat':
            burst(ctx, out, at, 0.045, 0.3, ['highpass', 7500]);
            break;
        case 'clap':
            // Hands do not land together: three quick bursts, then the body of the clap.
            for (const d of [0, 0.011, 0.023])
                burst(ctx, out, at + d, 0.02, 0.45, ['bandpass', 1500, 1.2]);
            burst(ctx, out, at + 0.03, 0.14, 0.5, ['bandpass', 1500, 1.2]);
            break;
        case 'tom':
            tone(ctx, out, at, 'sine', 210, 95, 0.18, 0.3, 0.8);
            break;
        case 'crash':
            burst(ctx, out, at, 1.1, 0.34, ['highpass', 5200]);
            burst(ctx, out, at, 0.5, 0.2, ['bandpass', 9000, 0.6]);
            break;
        case 'cowbell': {
            const band = ctx.createBiquadFilter();
            band.type = 'bandpass';
            band.frequency.value = 900;
            band.Q.value = 1.5;
            band.connect(out);
            tone(ctx, band, at, 'square', 540, 540, 0.01, 0.22, 0.4);
            tone(ctx, band, at, 'square', 805, 805, 0.01, 0.22, 0.4);
            break;
        }
        case 'shaker':
            burst(ctx, out, at, 0.07, 0.24, ['bandpass', 6200, 1.4], 0.012);
            break;
        case 'scratch': {
            // A record pushed forward and pulled back: the band sweeps up, then down.
            const f = burst(ctx, out, at, 0.26, 0.55, ['bandpass', 500, 4], 0.01);
            f.frequency.exponentialRampToValueAtTime(3200, at + 0.09);
            f.frequency.exponentialRampToValueAtTime(700, at + 0.2);
            break;
        }
        case 'laser':
            tone(ctx, out, at, 'sawtooth', 1900, 180, 0.28, 0.3, 0.3);
            break;
        case 'zap':
            tone(ctx, out, at, 'square', 220, 1700, 0.13, 0.16, 0.24);
            break;
        case 'whoosh': {
            const f = burst(ctx, out, at, 0.9, 0.5, ['bandpass', 300, 2.2], 0.45);
            f.frequency.exponentialRampToValueAtTime(4200, at + 0.6);
            break;
        }
    }
}
/**
 * Where everything in a song or a live session is mixed: a little compression so that a
 * chord over a full beat does not clip, then the volume.
 */
export function createMaster(ctx, dest, volume = 0.9) {
    const input = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    const out = ctx.createGain();
    out.gain.value = volume;
    input.connect(comp).connect(out).connect(dest);
    return { input, out };
}
