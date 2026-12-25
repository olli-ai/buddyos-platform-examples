/*
 * A song into an audio file, in the browser.
 *
 * The arrangement is played into an OfflineAudioContext by the same instruments the page
 * plays live (synth.js), which is faster than real time and gives the same result every
 * time. The samples are then encoded as Opus with WebCodecs and wrapped in an Ogg file
 * (ogg.js). A browser with no Opus encoder gets a WAV instead: BuddyOS plays
 * both, so the song still saves and still plays on the speaker.
 */
import { frequencyOf, playEvents, secondsOf } from './arrangement.js';
import { encodeWav, muxOggOpus } from './ogg.js';
import { createMaster, playNote, playSound } from './synth.js';
/** Room after the last beat for the last note to ring out. */
const TAIL_S = 1.2;
const LEAD_S = 0.03;
const OPUS_RATE = 48000;
const WAV_RATE = 22050;
/** What libopus needs to get going at 48 kHz, used when the browser does not say. */
const DEFAULT_PRE_SKIP = 312;
/** Put every sound of the song on `ctx`, the first beat at `startAt` seconds. */
export function schedule(ctx, dest, a, startAt, fromBeat = 0) {
    const spb = 60 / a.bpm;
    for (const e of playEvents(a)) {
        if (e.t < fromBeat)
            continue;
        const at = startAt + (e.t - fromBeat) * spb;
        if (e.kind === 'note')
            playNote(ctx, dest, e.instrument, frequencyOf(e.p), e.gain, at, e.d * spb);
        else
            playSound(ctx, dest, e.s, e.gain, at);
    }
}
/** How far ahead of the render the sound graph is built, in seconds. */
const WINDOW_S = 1;
export async function renderToBuffer(a, sampleRate) {
    const seconds = LEAD_S + secondsOf(a) + TAIL_S;
    const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    const ctx = new Offline(1, Math.ceil(seconds * sampleRate), sampleRate);
    const master = createMaster(ctx, ctx.destination);
    if (typeof ctx.suspend !== 'function') {
        // No way to pause the render (Firefox): everything goes on the graph up front.
        schedule(ctx, master.input, a, LEAD_S);
        return ctx.startRendering();
    }
    // A node that has not started yet still costs a visit on every block rendered, so a
    // long song put on the graph all at once renders slower than it plays. Instead the
    // render is paused every WINDOW_S and only the next window's sounds are added; the
    // ones that have finished have already left the graph.
    const spb = 60 / a.bpm;
    const events = playEvents(a);
    let next = 0;
    const fill = (until) => {
        for (; next < events.length; next++) {
            const e = events[next];
            const at = LEAD_S + e.t * spb;
            if (at >= until)
                break;
            if (e.kind === 'note')
                playNote(ctx, master.input, e.instrument, frequencyOf(e.p), e.gain, at, e.d * spb);
            else
                playSound(ctx, master.input, e.s, e.gain, at);
        }
    };
    fill(WINDOW_S);
    for (let t = WINDOW_S; t < seconds; t += WINDOW_S) {
        // Paused exactly at t: what is added now starts at t or later, so nothing is late.
        void ctx.suspend(t).then(() => { fill(t + WINDOW_S); void ctx.resume(); });
    }
    return ctx.startRendering();
}
/** Fade the last moments to nothing, so a note still ringing does not end on a click. */
function fadeOut(samples, sampleRate) {
    const n = Math.min(samples.length, Math.floor(sampleRate * 0.25));
    for (let i = 0; i < n; i++)
        samples[samples.length - 1 - i] *= i / n;
}
async function opusConfig() {
    const Encoder = globalThis.AudioEncoder;
    if (!Encoder || !globalThis.AudioData)
        return null;
    const config = { codec: 'opus', sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate: 64000 };
    try {
        const support = await Encoder.isConfigSupported(config);
        return support?.supported ? config : null;
    }
    catch {
        return null;
    }
}
async function encodeOgg(samples, config) {
    const packets = [];
    let preSkip = DEFAULT_PRE_SKIP;
    let failure = null;
    const encoder = new globalThis.AudioEncoder({
        output(chunk, meta) {
            // Where the browser hands over its own OpusHead, take the real start-up delay from it.
            const desc = meta?.decoderConfig?.description;
            if (desc) {
                const head = new Uint8Array(desc instanceof ArrayBuffer ? desc : desc.buffer, desc.byteOffset || 0, desc.byteLength);
                if (head.length >= 12 && String.fromCharCode(...head.subarray(0, 8)) === 'OpusHead') {
                    preSkip = head[10] | (head[11] << 8);
                }
            }
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            packets.push({ data, samples: Math.round((chunk.duration ?? 20000) * OPUS_RATE / 1e6) });
        },
        error(e) { failure = e; },
    });
    encoder.configure(config);
    const FRAME = OPUS_RATE / 10; // feed it a tenth of a second at a time
    for (let i = 0; i < samples.length; i += FRAME) {
        const part = samples.subarray(i, Math.min(samples.length, i + FRAME));
        const data = new globalThis.AudioData({
            format: 'f32-planar', sampleRate: OPUS_RATE, numberOfFrames: part.length,
            numberOfChannels: 1, timestamp: Math.round(i * 1e6 / OPUS_RATE), data: part,
        });
        encoder.encode(data);
        data.close();
    }
    await encoder.flush();
    encoder.close();
    if (failure)
        throw failure;
    if (!packets.length)
        throw new Error('the encoder produced no audio');
    return muxOggOpus(packets, { channels: 1, preSkip, inputRate: OPUS_RATE, inputSamples: samples.length });
}
/** The song as a file ready to upload: OGG/Opus where the browser can, WAV where it cannot. */
export async function renderSong(a) {
    const config = await opusConfig();
    if (config) {
        try {
            const buffer = await renderToBuffer(a, OPUS_RATE);
            const samples = buffer.getChannelData(0);
            fadeOut(samples, OPUS_RATE);
            const bytes = await encodeOgg(samples, config);
            return { blob: new Blob([bytes], { type: 'audio/ogg' }), contentType: 'audio/ogg', seconds: buffer.duration };
        }
        catch (e) {
            // An encoder that says yes and then fails: the WAV below still saves the song.
            console.warn('[music] Opus encoding failed, saving a WAV instead', e);
        }
    }
    const buffer = await renderToBuffer(a, WAV_RATE);
    const samples = buffer.getChannelData(0);
    fadeOut(samples, WAV_RATE);
    return { blob: new Blob([encodeWav(samples, WAV_RATE)], { type: 'audio/wav' }), contentType: 'audio/wav', seconds: buffer.duration };
}
