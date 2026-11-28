import { describe, expect, it, vi } from "vitest";
import type { Partners } from "../partners";
import { cameraHint, type HintRequest } from "./hint";

const request: HintRequest = {
  frame: { mimeType: "image/jpeg", data: new Uint8Array([1, 2, 3]) },
  slot: { itemId: "i1", partId: "p1", title: "Open meter cabinet", description: "" },
  speak: false,
};

function fakes(reply: { hint: string; message: string }) {
  const generateJson = vi.fn(async () => ({ data: reply, usage: {} }));
  const textToSpeech = vi.fn(async () => ({ mimeType: "audio/wav", data: new Uint8Array([104, 105]) }));
  const partners = { gemini: { generateJson }, gradium: { textToSpeech } } as unknown as Pick<Partners, "gemini" | "gradium">;
  return { partners, generateJson, textToSpeech };
}

describe("cameraHint", () => {
  it("makes one fast call with the frame and the slot title", async () => {
    const { partners, generateJson } = fakes({ hint: "open_cover", message: "Open the cabinet door." });
    const hint = await cameraHint(partners, { ...request, previousProblem: "Door was closed." });
    expect(hint).toEqual({ hint: "open_cover", message: "Open the cabinet door." });
    expect(generateJson).toHaveBeenCalledTimes(1);
    const call = (generateJson.mock.calls[0] as unknown[])[0] as { tier: string; step: string; prompt: string; images: unknown[] };
    expect(call.tier).toBe("fast");
    expect(call.step).toBe("camera_hint");
    expect(call.prompt).toContain("Open meter cabinet");
    expect(call.prompt).toContain("Door was closed.");
    expect(call.images).toHaveLength(1);
  });

  it("uses the standard sentence when the model's sentence is empty or too long", async () => {
    expect((await cameraHint(fakes({ hint: "move_right", message: " " }).partners, request)).message).toBe("Move right.");
    expect((await cameraHint(fakes({ hint: "move_right", message: "x".repeat(200) }).partners, request)).message).toBe("Move right.");
  });

  it("adds speech only when asked and only for a new hint", async () => {
    const quiet = fakes({ hint: "move_closer", message: "Move closer." });
    expect((await cameraHint(quiet.partners, request)).audioDataUrl).toBeUndefined();
    expect(quiet.textToSpeech).not.toHaveBeenCalled();

    const spoken = fakes({ hint: "move_closer", message: "Move closer." });
    expect((await cameraHint(spoken.partners, { ...request, speak: true })).audioDataUrl).toBe("data:audio/wav;base64,aGk=");

    const repeated = fakes({ hint: "move_closer", message: "Move closer." });
    expect((await cameraHint(repeated.partners, { ...request, speak: true, lastHint: "move_closer" })).audioDataUrl).toBeUndefined();
    expect(repeated.textToSpeech).not.toHaveBeenCalled();
  });

  it("still returns the hint when speech fails", async () => {
    const { partners, textToSpeech } = fakes({ hint: "ok", message: "Good, hold still." });
    textToSpeech.mockRejectedValueOnce(new Error("no key"));
    expect(await cameraHint(partners, { ...request, speak: true })).toEqual({ hint: "ok", message: "Good, hold still." });
  });
});
