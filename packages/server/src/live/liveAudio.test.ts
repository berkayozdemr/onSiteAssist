import { LIVE_SPEAKER, LiveAudioReplySchema, type Fact } from "@onsite/shared";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RunInProgressError, startRun } from "../pipeline/run";
import { fakeDeps, seedVisit, VISIT_ID, type FetchCall } from "../testing/fakes";
import { parsePending } from "./liveAudio";
import { liveAudioRoute } from "./routes";

// The pipeline has its own tests. Here it is enough to see which run each piece of the talk asks for.
vi.mock("../pipeline/run", async (original) => ({
  ...(await original<typeof import("../pipeline/run")>()),
  startRun: vi.fn((_deps: unknown, request: { visitId: string }) => ({ visitId: request.visitId, runId: "r_test" })),
}));
const runRequests = () => vi.mocked(startRun).mock.calls.map(([, request]) => request);

const hears = (text: string) => (call: FetchCall) =>
  call.url.includes("/post/speech/asr") ? new Response(text ? JSON.stringify({ type: "text", text }) + "\n" : "") : new Response("unexpected", { status: 500 });

function setup(heard: string) {
  const deps = fakeDeps({ fetch: hears(heard) });
  const app = new Hono();
  app.post("/api/visits/:id/live-audio", liveAudioRoute(deps));
  const send = async (fields: { audio?: string | false; pending?: string; offsetSeconds?: string } = {}, visitId = VISIT_ID) => {
    const form = new FormData();
    if (fields.audio !== false) form.set("audio", new File([new Uint8Array([1, 2, 3])], "piece.wav", { type: fields.audio ?? "audio/wav" }));
    if (fields.pending) form.set("pending", fields.pending);
    if (fields.offsetSeconds) form.set("offsetSeconds", fields.offsetSeconds);
    // A form needs at least one field to be sent as multipart.
    form.set("live", "1");
    return app.request(`/api/visits/${visitId}/live-audio`, { method: "POST", body: form });
  };
  const reply = async (fields?: Parameters<typeof send>[0]) => LiveAudioReplySchema.parse(await (await send(fields)).json());
  return { ...deps, send, reply };
}

const fact = (segmentIndex: number): Fact => ({
  factId: `f_${segmentIndex}`,
  visitId: VISIT_ID,
  key: "main_fuse_rating_a",
  value: "35",
  confidence: 0.9,
  source: { type: "transcript", segmentIndex, quote: "35 amps", speakerRole: "unknown", certainty: "stated", origin: "meeting" },
  supersedes: null,
  createdAt: "2026-11-28T16:00:00.000Z",
});

beforeEach(() => {
  vi.mocked(startRun).mockClear();
});

describe("live audio", () => {
  it("stores what was heard as a meeting segment and starts a run for it", async () => {
    const t = setup("The main fuse is 35 amps.");
    await seedVisit(t.store);
    const reply = await t.reply({ offsetSeconds: "42" });

    expect(reply).toEqual({ text: "The main fuse is 35 amps.", segmentIndex: 0, runId: "r_test", pending: [] });
    expect(await t.store.listSegments(VISIT_ID)).toEqual([
      { visitId: VISIT_ID, segmentIndex: 0, speaker: LIVE_SPEAKER, speakerRole: "unknown", text: "The main fuse is 35 amps.", timeSeconds: 42, origin: "meeting" },
    ]);
    expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_text", segmentIndexes: [0] } }]);
  });

  it("hands a piece back as pending while a run is busy, and takes it along with the next call", async () => {
    const t = setup("The roof was redone in 2010.");
    await seedVisit(t.store);
    vi.mocked(startRun).mockImplementationOnce(() => {
      throw new RunInProgressError(VISIT_ID);
    });

    const first = await t.reply();
    expect(first).toMatchObject({ segmentIndex: 0, runId: null, pending: [0] });

    const second = await t.reply({ pending: "0" });
    expect(second).toMatchObject({ segmentIndex: 1, runId: "r_test", pending: [] });
    expect(runRequests().at(-1)).toMatchObject({ trigger: { type: "new_text", segmentIndexes: [0, 1] } });
  });

  it("starts the waiting segments without new audio, and nothing when nothing waits", async () => {
    const t = setup("unused");
    await seedVisit(t.store);
    await t.store.insert("transcript_segments", [
      { visitId: VISIT_ID, segmentIndex: 0, speaker: LIVE_SPEAKER, speakerRole: "unknown", text: "Already read.", timeSeconds: null, origin: "meeting" },
      { visitId: VISIT_ID, segmentIndex: 1, speaker: LIVE_SPEAKER, speakerRole: "unknown", text: "Still waiting.", timeSeconds: null, origin: "meeting" },
      { visitId: VISIT_ID, segmentIndex: 2, speaker: "Consultant", speakerRole: "consultant", text: "A voice note.", timeSeconds: null, origin: "voice_note" },
    ]);
    await t.store.insert("facts", [fact(0)]);

    // Segment 0 already has facts, 2 is not from the live recording and 9 does not exist: only 1 is run.
    expect(await t.reply({ audio: false, pending: "0,1,2,9" })).toEqual({ text: "", segmentIndex: null, runId: "r_test", pending: [] });
    expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_text", segmentIndexes: [1] } }]);

    vi.mocked(startRun).mockClear();
    expect(await t.reply({ audio: false })).toEqual({ text: "", segmentIndex: null, runId: null, pending: [] });
    expect(runRequests()).toEqual([]);
  });

  it("stores nothing for a piece without speech", async () => {
    const t = setup("");
    await seedVisit(t.store);
    expect(await t.reply()).toEqual({ text: "", segmentIndex: null, runId: null, pending: [] });
    expect(await t.store.listSegments(VISIT_ID)).toEqual([]);
    expect(runRequests()).toEqual([]);
  });

  it("turns down audio it cannot read and visits it does not know", async () => {
    const t = setup("Hello.");
    await seedVisit(t.store);
    expect((await t.send({ audio: "audio/webm" })).status).toBe(415);
    expect((await t.send({}, "v_nope")).status).toBe(404);
  });

  it("reads the pending field strictly", () => {
    expect(parsePending("3, 4,7")).toEqual([3, 4, 7]);
    expect(parsePending("1,-2,x,2.5,")).toEqual([1]);
    expect(parsePending(undefined)).toEqual([]);
  });
});
