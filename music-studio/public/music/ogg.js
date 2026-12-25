/*
 * Opus packets into an Ogg file (RFC 3533 pages, RFC 7845 Opus mapping).
 *
 * The browser can ENCODE Opus (WebCodecs) but only Firefox will WRITE an .ogg, and a
 * saved song has to be the same kind of file whichever browser made it. An Ogg file is
 * simple enough to write by hand: a stream of pages, each a 27-byte header, a table of
 * segment lengths and the packet bytes, with a CRC over the lot.
 *
 * No imports and no browser APIs.
 */
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let r = i << 24;
        for (let j = 0; j < 8; j++)
            r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
        table[i] = r >>> 0;
    }
    return table;
})();
/** Ogg's CRC-32: polynomial 0x04c11db7, no reflection, start 0, no final xor. */
export function oggCrc(bytes) {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++)
        crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
    return crc >>> 0;
}
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** The identification header: who we are, how many samples to skip at the start. */
export function opusHead(channels, preSkip, inputRate) {
    const b = new Uint8Array(19);
    const v = new DataView(b.buffer);
    b.set(ascii('OpusHead'), 0);
    b[8] = 1; // version
    b[9] = channels;
    v.setUint16(10, preSkip, true);
    v.setUint32(12, inputRate, true);
    v.setInt16(16, 0, true); // output gain
    b[18] = 0; // channel mapping family: mono or stereo
    return b;
}
export function opusTags(vendor, comments = []) {
    const enc = new TextEncoder();
    const vend = enc.encode(vendor);
    const coms = comments.map((c) => enc.encode(c));
    const b = new Uint8Array(8 + 4 + vend.length + 4 + coms.reduce((n, c) => n + 4 + c.length, 0));
    const v = new DataView(b.buffer);
    b.set(ascii('OpusTags'), 0);
    let o = 8;
    v.setUint32(o, vend.length, true);
    o += 4;
    b.set(vend, o);
    o += vend.length;
    v.setUint32(o, coms.length, true);
    o += 4;
    for (const c of coms) {
        v.setUint32(o, c.length, true);
        o += 4;
        b.set(c, o);
        o += c.length;
    }
    return b;
}
function page(serial, sequence, granule, flags, packets) {
    // Lacing: a packet is cut into 255-byte segments, and a segment shorter than 255
    // (0 if the packet is a multiple of 255) ends it.
    const lacing = [];
    let body = 0;
    for (const p of packets) {
        let left = p.length;
        while (left >= 255) {
            lacing.push(255);
            left -= 255;
        }
        lacing.push(left);
        body += p.length;
    }
    const out = new Uint8Array(27 + lacing.length + body);
    const v = new DataView(out.buffer);
    out.set(ascii('OggS'), 0);
    out[4] = 0; // stream structure version
    out[5] = flags; // 2 = first page, 4 = last page
    // The granule position is 64 bits; a song's sample count fits in the low 53.
    v.setUint32(6, granule >>> 0, true);
    v.setUint32(10, Math.floor(granule / 0x100000000), true);
    v.setUint32(14, serial, true);
    v.setUint32(18, sequence, true);
    v.setUint32(22, 0, true); // CRC, filled in below
    out[26] = lacing.length;
    out.set(lacing, 27);
    let o = 27 + lacing.length;
    for (const p of packets) {
        out.set(p, o);
        o += p.length;
    }
    v.setUint32(22, oggCrc(out), true);
    return out;
}
/** Segments one packet takes in a page's table. */
const segmentsOf = (p) => Math.floor(p.length / 255) + 1;
/**
 * A whole Ogg Opus file from encoded packets.
 *
 * `preSkip` is the encoder's start-up delay in 48 kHz samples, which a player drops.
 * `inputSamples` is how many 48 kHz samples went INTO the encoder: the last page's
 * position is set from it, so a player also drops the padding the final frame carries.
 */
export function muxOggOpus(packets, opts) {
    const serial = opts.serial ?? 0x62756464; // 'budd'
    const pages = [];
    let seq = 0;
    pages.push(page(serial, seq++, 0, 2, [opusHead(opts.channels, opts.preSkip, opts.inputRate)]));
    pages.push(page(serial, seq++, 0, 0, [opusTags(opts.vendor ?? 'Music Studio')]));
    const end = opts.preSkip + opts.inputSamples;
    let batch = [];
    let segments = 0;
    let position = 0; // samples decoded by the end of the batch
    const flush = (last) => {
        if (!batch.length && !last)
            return;
        pages.push(page(serial, seq++, last ? Math.min(position, end) : position, last ? 4 : 0, batch));
        batch = [];
        segments = 0;
    };
    packets.forEach((p, i) => {
        // About a second to a page (50 packets of 20 ms), and never more than its table holds.
        if (batch.length >= 50 || segments + segmentsOf(p.data) > 255)
            flush(false);
        batch.push(p.data);
        segments += segmentsOf(p.data);
        position += p.samples;
        if (i === packets.length - 1)
            flush(true);
    });
    if (!packets.length)
        flush(true);
    const out = new Uint8Array(pages.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of pages) {
        out.set(p, o);
        o += p.length;
    }
    return out;
}
/** 16-bit PCM WAV, mono. The fallback where the browser cannot encode Opus. */
export function encodeWav(samples, sampleRate) {
    const out = new Uint8Array(44 + samples.length * 2);
    const v = new DataView(out.buffer);
    out.set(ascii('RIFF'), 0);
    v.setUint32(4, 36 + samples.length * 2, true);
    out.set(ascii('WAVEfmt '), 8);
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, 1, true); // mono
    v.setUint32(24, sampleRate, true);
    v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    out.set(ascii('data'), 36);
    v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return out;
}
