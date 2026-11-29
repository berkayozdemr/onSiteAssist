/**
 * How long a recording plays, read from the file itself and without decoding it.
 *
 * The size of an upload says little about the work it causes: ten megabytes of Ogg Opus can be hours of speech,
 * and every second is transcribed and paid for. So a voice note is measured before it is sent anywhere, and one
 * that is longer than a note can be is turned down.
 *
 *   WAV        only plain PCM (and float). The length follows from the sample rate, the channels and the sample
 *              size in the header and the bytes that are really there. The header's own size fields and its
 *              "bytes per second" are not trusted. A packed WAV format is not accepted at all.
 *   Ogg Opus   every packet is walked. An Opus packet says in its first byte how much sound it holds, so the
 *              length is the sum over all packets. The positions written into the pages are not trusted.
 *
 * Null means the file cannot be measured. The caller turns such a file down.
 */

const ascii = (data: Uint8Array, at: number, length: number) => String.fromCharCode(...data.subarray(at, at + length));
const u16 = (data: Uint8Array, at: number) => (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8);
const u32 = (data: Uint8Array, at: number) => (u16(data, at) | (u16(data, at + 2) << 16)) >>> 0;

/** Speech needs at least telephone quality. A lower rate would make a long recording small. */
const MIN_SAMPLE_RATE = 8000;

function wavSeconds(data: Uint8Array): number | null {
  if (data.length < 44 || ascii(data, 0, 4) !== "RIFF" || ascii(data, 8, 4) !== "WAVE") return null;
  let bytesPerSecond = 0;
  let at = 12;
  while (at + 8 <= data.length) {
    const id = ascii(data, at, 4);
    const size = u32(data, at + 4);
    if (id === "fmt ") {
      const format = u16(data, at + 8);
      const channels = u16(data, at + 10);
      const sampleRate = u32(data, at + 12);
      const bits = u16(data, at + 22);
      // 1 is PCM, 3 is float, 0xfffe is the long header for the same two.
      if (![1, 3, 0xfffe].includes(format)) return null;
      if (channels < 1 || channels > 2 || sampleRate < MIN_SAMPLE_RATE || sampleRate > 96_000 || ![8, 16, 24, 32].includes(bits)) return null;
      bytesPerSecond = sampleRate * channels * (bits / 8);
    }
    if (id === "data") {
      if (!bytesPerSecond) return null;
      // Everything after the header of the data part counts, whatever size the header claims.
      return (data.length - (at + 8)) / bytesPerSecond;
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** Milliseconds of sound in one Opus frame, by the "config" in the packet's first byte (RFC 6716, section 3.1). */
function opusFrameMs(config: number): number {
  if (config < 12) return [10, 20, 40, 60][config % 4]!;
  if (config < 16) return [10, 20][config % 2]!;
  return [2.5, 5, 10, 20][config % 4]!;
}

function oggOpusSeconds(data: Uint8Array): number | null {
  let at = 0;
  let packets = 0;
  let ms = 0;
  /** The first two bytes of the packet that is being read, and how many of its bytes were seen. */
  let head: number[] = [];
  let packetBytes = 0;
  let sawOpusHead = false;

  const endPacket = () => {
    packets++;
    // The first two packets are the stream's header and its tags.
    if (packets === 1) sawOpusHead = packetBytes >= 8;
    else if (packets > 2 && packetBytes > 0) {
      const toc = head[0]!;
      const code = toc & 3;
      const frames = code === 0 ? 1 : code === 3 ? (head[1] ?? 0) & 0x3f : 2;
      ms += frames * opusFrameMs(toc >> 3);
    }
    head = [];
    packetBytes = 0;
  };

  while (at + 27 <= data.length) {
    if (ascii(data, at, 4) !== "OggS") return null;
    const segments = data[at + 26]!;
    const table = at + 27;
    let body = table + segments;
    if (body > data.length) return null;
    if (packets === 0 && packetBytes === 0 && ascii(data, body, 8) !== "OpusHead") return null;
    for (let i = 0; i < segments; i++) {
      const length = data[table + i]!;
      for (let k = 0; k < Math.min(length, 2 - head.length); k++) head.push(data[body + k]!);
      packetBytes += length;
      body += length;
      // A segment shorter than 255 bytes ends its packet.
      if (length < 255) endPacket();
    }
    if (body > data.length) return null;
    at = body;
  }
  if (!sawOpusHead || at !== data.length) return null;
  return ms / 1000;
}

/** The playing time in seconds, or null when the file is not a WAV or Ogg Opus recording that can be measured. */
export function audioSeconds(audio: { mimeType: string; data: Uint8Array }): number | null {
  const { data } = audio;
  if (data.length >= 4 && ascii(data, 0, 4) === "RIFF") return wavSeconds(data);
  if (data.length >= 4 && ascii(data, 0, 4) === "OggS") return oggOpusSeconds(data);
  return null;
}
