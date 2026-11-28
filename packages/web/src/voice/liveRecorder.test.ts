import { describe, expect, it } from "vitest";
import { createPieceCutter } from "./liveRecorder";

const RATE = 16000;
const BUFFER = 4096;
const buffer = (level: number) => new Float32Array(BUFFER).fill(level);
const buffersFor = (seconds: number) => Math.ceil((seconds * RATE) / BUFFER);

function cutter() {
  const pieces: { seconds: number; offsetSeconds: number }[] = [];
  const c = createPieceCutter({ sampleRate: RATE, onPiece: (chunks, offsetSeconds) => pieces.push({ seconds: chunks.reduce((sum, chunk) => sum + chunk.length, 0) / RATE, offsetSeconds }) });
  const feed = (level: number, seconds: number) => {
    for (let i = 0; i < buffersFor(seconds); i++) c.push(buffer(level));
  };
  return { pieces, feed, flush: c.flush };
}

describe("live recording pieces", () => {
  it("cuts at a pause once the piece is long enough", () => {
    const t = cutter();
    t.feed(0.1, 14);
    expect(t.pieces).toHaveLength(0);
    t.feed(0, 1);
    expect(t.pieces).toHaveLength(1);
    expect(t.pieces[0]!.seconds).toBeGreaterThan(14);
    expect(t.pieces[0]!.seconds).toBeLessThan(15);
  });

  it("cuts after 25 seconds when nobody pauses", () => {
    const t = cutter();
    t.feed(0.1, 60);
    expect(t.pieces).toHaveLength(2);
    expect(t.pieces[0]!.seconds).toBeLessThanOrEqual(25.3);
    expect(t.pieces[1]!.offsetSeconds).toBeGreaterThanOrEqual(25);
  });

  it("sends nothing for a quiet room, and starts a piece at the first word", () => {
    const t = cutter();
    t.feed(0.001, 120);
    t.flush();
    expect(t.pieces).toHaveLength(0);
    t.feed(0.1, 5);
    t.flush();
    expect(t.pieces).toHaveLength(1);
    expect(t.pieces[0]!.offsetSeconds).toBeGreaterThanOrEqual(120);
    expect(t.pieces[0]!.seconds).toBeLessThan(6);
  });

  it("drops a piece with less than a second of speech", () => {
    const t = cutter();
    t.feed(0.1, 0.5);
    t.feed(0, 3);
    t.flush();
    expect(t.pieces).toHaveLength(0);
  });
});
