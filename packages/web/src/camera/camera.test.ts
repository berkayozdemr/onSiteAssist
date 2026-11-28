import { describe, expect, it } from "vitest";
import { laplacianVariance } from "./blur";
import { averageBrightness } from "./brightness";
import { createLocalChecker, measureFrame, thresholdsFor } from "./checks";
import { frameSignature, signatureDifference, toGray, type GrayFrame } from "./frame";
import { createHintGate } from "./hintClient";
import { cameraLink } from "./link";
import { overlayShapeFrom, pickOverlayShape } from "./shape";

const W = 240;
const H = 180;

function frame(fn: (x: number, y: number) => number): GrayFrame {
  const luma = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) luma[y * W + x] = Math.max(0, Math.min(255, Math.round(fn(x, y))));
  return { width: W, height: H, luma };
}
/** Sharp stripes, like the digits and edges of a meter. */
const sharp = (shift = 0) => frame((x) => (Math.floor((x + shift) / 6) % 2 === 0 ? 200 : 60));
/** The same stripes smeared out. */
const blurred = frame((x) => 130 + 70 * Math.sin((x / 60) * Math.PI));
const dark = frame((x) => (Math.floor(x / 6) % 2 === 0 ? 14 : 4));

describe("frame checks", () => {
  it("converts RGBA to brightness", () => {
    const gray = toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
    expect([...gray.luma]).toEqual([255, 0]);
  });

  it("measures brightness", () => {
    expect(averageBrightness(frame(() => 120))).toBe(120);
    expect(averageBrightness(dark)).toBeLessThan(20);
  });

  it("gives a sharp picture a much higher Laplacian variance than a blurred one", () => {
    expect(laplacianVariance(frame(() => 120))).toBe(0);
    expect(laplacianVariance(sharp())).toBeGreaterThan(1000);
    expect(laplacianVariance(blurred)).toBeLessThan(10);
  });

  it("tells a changed picture from the same picture", () => {
    const a = frameSignature(frame((x) => x));
    expect(signatureDifference(a, frameSignature(frame((x) => x)))).toBe(0);
    expect(signatureDifference(a, frameSignature(frame((x) => 239 - x)))).toBeGreaterThan(50);
  });

  it("passes a bright, sharp, steady picture and names the problem otherwise", () => {
    const thresholds = thresholdsFor("meter_display");
    const steady = createLocalChecker(thresholds);
    let check = steady.add(measureFrame(sharp()));
    for (let i = 0; i < 3; i++) check = steady.add(measureFrame(sharp()));
    expect(check).toMatchObject({ ok: true, dark: false, blurry: false, moving: false });

    const inTheDark = createLocalChecker(thresholds);
    for (let i = 0; i < 3; i++) check = inTheDark.add(measureFrame(dark));
    expect(check).toMatchObject({ ok: false, dark: true, blurry: false });

    const soft = createLocalChecker(thresholds);
    for (let i = 0; i < 3; i++) check = soft.add(measureFrame(blurred));
    expect(check).toMatchObject({ ok: false, dark: false, blurry: true });

    const shaking = createLocalChecker(thresholds);
    for (let i = 0; i < 4; i++) check = shaking.add(measureFrame(frame((x) => (i % 2 === 0 ? x : 239 - x))));
    expect(check).toMatchObject({ ok: false, moving: true });
  });

  it("asks less sharpness of plain surfaces", () => {
    expect(thresholdsFor("wall_area").minSharpness).toBeLessThan(thresholdsFor("nameplate").minSharpness);
    expect(thresholdsFor("nameplate", { minSharpness: 99 }).minSharpness).toBe(99);
  });
});

describe("hint gate", () => {
  const a = frameSignature(frame((x) => x));
  const b = frameSignature(frame((x) => 239 - x));

  it("sends only good, changed frames, one at a time, at most every 1.5 seconds", () => {
    const gate = createHintGate();
    expect(gate.shouldSend({ now: 0, localOk: false, signature: a })).toBe(false);
    expect(gate.shouldSend({ now: 0, localOk: true, signature: a })).toBe(true);
    gate.started(0, a);
    expect(gate.shouldSend({ now: 5000, localOk: true, signature: b })).toBe(false); // still waiting for the reply
    gate.succeeded();
    expect(gate.shouldSend({ now: 1000, localOk: true, signature: b })).toBe(false); // too soon
    expect(gate.shouldSend({ now: 2000, localOk: true, signature: a })).toBe(false); // same picture
    expect(gate.shouldSend({ now: 2000, localOk: true, signature: b })).toBe(true);
  });

  it("waits longer after each failure and stops at the session limit", () => {
    const gate = createHintGate({ minIntervalMs: 1500, minChange: 5, maxRequestsPerSession: 2 });
    gate.started(0, a);
    gate.failed(100);
    expect(gate.shouldSend({ now: 2000, localOk: true, signature: a })).toBe(false);
    expect(gate.shouldSend({ now: 3200, localOk: true, signature: a })).toBe(true);
    gate.started(3200, a);
    gate.succeeded();
    expect(gate.exhausted()).toBe(true);
    expect(gate.shouldSend({ now: 99_999, localOk: true, signature: b })).toBe(false);
  });
});

describe("overlay shape", () => {
  it("picks a shape from the slot titles of the example checklist", () => {
    expect(pickOverlayShape("Open meter cabinet")).toBe("cabinet");
    expect(pickOverlayShape("Meter 1.8.0 (readable meter number and reading)")).toBe("meter_display");
    expect(pickOverlayShape("Service connection box")).toBe("service_box");
    expect(pickOverlayShape("Nameplate of the current heating system", "Nameplate")).toBe("nameplate");
    expect(pickOverlayShape("Roof tile")).toBe("roof_tile");
    expect(pickOverlayShape("Wall penetration, inside")).toBe("wall_area");
    expect(pickOverlayShape("Power of attorney")).toBe("frame");
  });

  it("lets the link force a shape", () => {
    expect(overlayShapeFrom("nameplate", "Roof tile")).toBe("nameplate");
    expect(overlayShapeFrom("nonsense", "Roof tile")).toBe("roof_tile");
  });
});

describe("camera link", () => {
  it("builds the address the checklist links to", () => {
    expect(cameraLink({ visitId: "v_1", itemId: "i 1", partId: "p1", title: "Open meter cabinet", problem: "Blurry" })).toBe(
      "/visits/v_1/camera/i%201/p1?title=Open+meter+cabinet&problem=Blurry",
    );
  });
});
