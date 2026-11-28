/**
 * The live coach against the real run: a visit that has nothing yet, two pieces of the talk one after the
 * other, and the checklist filling piece by piece. Step 4 and the model of step 5 are stand-ins.
 */
import { answerKey, type TranscriptSegment } from "@onsite/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Partners } from "../partners";
import { fakeGemini, fakeStore, saidFact, testChecklist, testConfig, type Script } from "../pipeline/testing";
import { handleLiveAudio } from "./liveAudio";

const steps = vi.hoisted(() => ({ understandTranscript: vi.fn() }));
vi.mock("../pipeline/04-transcript", async (original) => ({ ...(await original<typeof import("../pipeline/04-transcript")>()), understandTranscript: steps.understandTranscript }));

const wav = { mimeType: "audio/wav", data: new Uint8Array([1, 2, 3]) };

function setup(script: Script) {
  const db = fakeStore({ checklist: testChecklist });
  const heard: string[] = [];
  const gradium = { speechToText: async () => ({ text: heard.shift() ?? "" }) } as unknown as Partners["gradium"];
  const deps = { config: testConfig(), partners: { store: db.store, gemini: fakeGemini(script).client, gradium } as Partners };
  const runDone = async (runId: string) => {
    await vi.waitFor(() => {
      const end = db.tables.progress_events.find((event) => event.runId === runId && (event.type === "run_completed" || event.type === "run_failed"));
      expect(end).toBeDefined();
      expect(end!.type).toBe("run_completed");
    });
  };
  const statusOf = async (itemId: string) => (await db.store.latestAnswers("v_test")).find((answer) => answerKey(answer) === itemId)?.status;
  return { deps, db, heard, runDone, statusOf };
}

beforeEach(() => {
  steps.understandTranscript.mockReset();
});

describe("live coach with the real run", () => {
  it("fills a visit that has nothing yet, piece by piece", async () => {
    const hp = saidFact("heat_pump_planned", "yes", { segment: 0 });
    const garden = saidFact("building_note", "There is a garden behind the house.", { segment: 1 });
    const t = setup({ "want a heat pump": { option: 1, factIds: [hp.factId] }, "Is there a garden": { option: 1, factIds: [garden.factId] } });
    steps.understandTranscript.mockImplementation(async (_ctx: unknown, segments: TranscriptSegment[]) => ({
      segments,
      facts: segments.flatMap((segment) => (segment.segmentIndex === 0 ? [hp] : segment.segmentIndex === 1 ? [garden] : [])),
    }));

    t.heard.push("Yes, we want a heat pump.");
    const first = await handleLiveAudio(t.deps, { visitId: "v_test", audio: wav });
    expect(first).toMatchObject({ segmentIndex: 0, pending: [] });
    await t.runDone(first.runId!);
    // The first piece gives the visit its first answers: the one that was said is filled, the rest is open.
    expect(await t.statusOf("wants_hp")).toBe("filled");
    expect(await t.statusOf("tile")).toBe("missing");
    expect(steps.understandTranscript.mock.calls[0]![1].map((segment: TranscriptSegment) => segment.segmentIndex)).toEqual([0]);

    t.heard.push("There is a garden behind the house.");
    const second = await handleLiveAudio(t.deps, { visitId: "v_test", audio: wav });
    expect(second).toMatchObject({ segmentIndex: 1, pending: [] });
    await t.runDone(second.runId!);
    expect(await t.statusOf("has_garden")).toBe("filled");
    // Only the new piece was read the second time.
    expect(steps.understandTranscript.mock.calls[1]![1].map((segment: TranscriptSegment) => segment.segmentIndex)).toEqual([1]);
  });

  it("keeps a piece that arrives during a run and runs it afterwards", async () => {
    const hp = saidFact("heat_pump_planned", "yes", { segment: 1 });
    const t = setup({ "want a heat pump": { option: 1, factIds: [hp.factId] } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    steps.understandTranscript.mockImplementation(async (_ctx: unknown, segments: TranscriptSegment[]) => {
      if (segments.some((segment) => segment.segmentIndex === 0)) await gate;
      return { segments, facts: segments.some((segment) => segment.segmentIndex === 1) ? [hp] : [] };
    });

    t.heard.push("Nice weather today.", "We do want a heat pump.");
    const first = await handleLiveAudio(t.deps, { visitId: "v_test", audio: wav });
    await vi.waitFor(() => expect(steps.understandTranscript).toHaveBeenCalledTimes(1));
    const second = await handleLiveAudio(t.deps, { visitId: "v_test", audio: wav });
    expect(second).toMatchObject({ segmentIndex: 1, runId: null, pending: [1] });

    release();
    await t.runDone(first.runId!);
    const retry = await handleLiveAudio(t.deps, { visitId: "v_test", pending: second.pending });
    expect(retry).toMatchObject({ text: "", segmentIndex: null, pending: [] });
    await t.runDone(retry.runId!);
    expect(await t.statusOf("wants_hp")).toBe("filled");
  });
});
