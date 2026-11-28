import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internalOnly } from "../internal/guard";
import type { GoogleIdentity } from "../internal/google";
import type { Partners } from "../partners";
import { createRunQueue, RUN_TASK_PATH, runTaskRoute, type RunQueue } from "./queue";
import { startRun } from "./run";
import type { PhotoRecord } from "@onsite/shared";
import { fakeGemini, fakeStore, photo, testChecklist, testConfig } from "./testing";
import type { SlotMatching } from "./types";

const steps = vi.hoisted(() => ({ analyzePhotos: vi.fn(), matchPhotosToSlots: vi.fn(), understandTranscript: vi.fn() }));
vi.mock("./02-photo-vision", () => ({ analyzePhotos: steps.analyzePhotos }));
vi.mock("./03-slot-matching", () => ({ matchPhotosToSlots: steps.matchPhotosToSlots }));
vi.mock("./04-transcript", async (original) => ({ ...(await original<typeof import("./04-transcript")>()), understandTranscript: steps.understandTranscript }));

const QUEUE_ENV = { RUN_QUEUE: "runs", GCP_PROJECT_ID: "proj", TASKS_SERVICE_ACCOUNT: "tasks@proj.iam.gserviceaccount.com", PUBLIC_BASE_URL: "https://app.example" };
const config = testConfig(QUEUE_ENV);
const emptyMatching: SlotMatching = { assignments: [], emptySlotIds: [], unsortedPhotoIds: [] };
const google = (email = QUEUE_ENV.TASKS_SERVICE_ACCOUNT): GoogleIdentity => ({
  accessToken: async () => "access-token",
  verifyIdToken: async (token, audience) => {
    if (token !== "good" || audience !== QUEUE_ENV.PUBLIC_BASE_URL) throw new Error("bad token");
    return { email, emailVerified: true };
  },
});

function setup(queue?: RunQueue, photos: PhotoRecord[] = []) {
  const db = fakeStore({ checklist: testChecklist, photos });
  const deps = { config, partners: { store: db.store, gemini: fakeGemini({}).client, runQueue: queue } as Partners };
  const app = new Hono();
  app.use("/internal/*", internalOnly({ config, google: google() }));
  app.post(RUN_TASK_PATH, runTaskRoute(deps));
  const deliver = (task: unknown, headers: Record<string, string> = {}) =>
    app.request(RUN_TASK_PATH, { method: "POST", headers: { Authorization: "Bearer good", "Content-Type": "application/json", ...headers }, body: JSON.stringify(task) });
  const events = (runId: string) => db.store.listProgress("v_test", runId, 0);
  return { db, deps, app, deliver, events };
}

beforeEach(() => {
  for (const step of Object.values(steps)) step.mockReset();
  steps.matchPhotosToSlots.mockResolvedValue(emptyMatching);
  steps.analyzePhotos.mockResolvedValue([]);
  steps.understandTranscript.mockResolvedValue({ segments: [], facts: [] });
});

describe("createRunQueue", () => {
  it("is off without a queue name, a project or a tasks account", () => {
    expect(createRunQueue(testConfig({ ...QUEUE_ENV, RUN_QUEUE: "" }), google())).toBeNull();
    expect(createRunQueue(testConfig({ ...QUEUE_ENV, TASKS_SERVICE_ACCOUNT: "" }), google())).toBeNull();
  });

  it("creates a Cloud Tasks task that calls the worker route, signed as the tasks account", async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response("{}"));
    await createRunQueue(config, google(), fetchFn)!.enqueue({ visitId: "v_1", runId: "r_1" });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(String(url)).toBe("https://cloudtasks.googleapis.com/v2/projects/proj/locations/europe-west3/queues/runs/tasks");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer access-token");
    const { task } = JSON.parse(init!.body as string);
    expect(task.httpRequest.url).toBe("https://app.example/internal/tasks/run");
    expect(task.httpRequest.oidcToken).toEqual({ serviceAccountEmail: QUEUE_ENV.TASKS_SERVICE_ACCOUNT, audience: "https://app.example" });
    expect(JSON.parse(Buffer.from(task.httpRequest.body, "base64").toString())).toEqual({ visitId: "v_1", runId: "r_1" });
  });

  it("rejects when Cloud Tasks refuses the task", async () => {
    const queue = createRunQueue(config, google(), async () => new Response("denied", { status: 403 }))!;
    await expect(queue.enqueue({ visitId: "v_1", runId: "r_1" })).rejects.toThrow("403");
  });
});

describe("startRun with a queue", () => {
  it("stores run_started at once, hands a full run to the queue and runs nothing in the process", async () => {
    const enqueue = vi.fn(async () => undefined);
    const { deps, events } = setup({ enqueue });
    const handle = startRun(deps, { scope: "full", visitId: "v_test" });
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalledWith(handle));
    expect((await events(handle.runId)).map((event) => event.type)).toEqual(["run_started"]);
  });

  it("keeps partial runs in the process", async () => {
    const enqueue = vi.fn(async () => undefined);
    const { deps, events } = setup({ enqueue });
    const handle = startRun(deps, { scope: "partial", visitId: "v_test", trigger: { type: "human_edit", itemId: "tile" } });
    await vi.waitFor(async () => expect((await events(handle.runId)).at(-1)?.type).toBe("run_completed"));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("runs in the process when the queue cannot be reached, without a second run_started", async () => {
    const { deps, events } = setup({ enqueue: async () => Promise.reject(new Error("queue down")) });
    const handle = startRun(deps, { scope: "full", visitId: "v_test" });
    await vi.waitFor(async () => expect((await events(handle.runId)).at(-1)?.type).toBe("run_completed"));
    const all = await events(handle.runId);
    expect(all.filter((event) => event.type === "run_started")).toHaveLength(1);
    expect(all.map((event) => event.seq)).toEqual(all.map((_, index) => index + 1));
  });
});

describe("POST /internal/tasks/run", () => {
  it("runs the queued run to the end under the same run id", async () => {
    const queued: { visitId: string; runId: string }[] = [];
    const { deps, deliver, events } = setup({ enqueue: async (task) => void queued.push(task) });
    const handle = startRun(deps, { scope: "full", visitId: "v_test" });
    await vi.waitFor(() => expect(queued).toHaveLength(1));

    const response = await deliver(queued[0]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "completed" });
    const all = await events(handle.runId);
    expect(all[0]!.type).toBe("run_started");
    expect(all.at(-1)!.type).toBe("run_completed");
    expect(all.filter((event) => event.type === "run_started")).toHaveLength(1);
  });

  it("continues after a server copy stopped: a retry goes on numbering after the stored events", async () => {
    const { db, deliver, events } = setup();
    const at = new Date().toISOString();
    await db.store.insert("progress_events", [
      { type: "run_started", scope: "full", visitId: "v_test", runId: "r_dead", seq: 1, at },
      { type: "step_started", step: "flatten", visitId: "v_test", runId: "r_dead", seq: 2, at },
    ]);
    const response = await deliver({ visitId: "v_test", runId: "r_dead" }, { "X-CloudTasks-TaskRetryCount": "1" });
    expect(await response.json()).toEqual({ outcome: "completed" });
    const all = await events("r_dead");
    expect(all.at(-1)!.type).toBe("run_completed");
    expect(all.map((event) => event.seq)).toEqual(all.map((_, index) => index + 1));
    expect(all.filter((event) => event.type === "run_started")).toHaveLength(1);
  });

  it("skips a task that is delivered twice", async () => {
    const { db, deliver } = setup();
    const at = new Date().toISOString();
    await db.store.insert("progress_events", [
      { type: "run_started", scope: "full", visitId: "v_test", runId: "r_twice", seq: 1, at },
      { type: "step_started", step: "flatten", visitId: "v_test", runId: "r_twice", seq: 2, at },
    ]);
    expect(await (await deliver({ visitId: "v_test", runId: "r_twice" })).json()).toEqual({ outcome: "skipped", reason: "already_running" });
    await db.store.insert("progress_events", [{ type: "run_completed", durationMs: 5, visitId: "v_test", runId: "r_twice", seq: 3, at }]);
    expect(await (await deliver({ visitId: "v_test", runId: "r_twice" }, { "X-CloudTasks-TaskRetryCount": "2" })).json()).toEqual({ outcome: "skipped", reason: "already_finished" });
  });

  it("answers 200 for a failed run, so the queue does not repeat a failure the app already shows", async () => {
    const { deliver, events } = setup(undefined, [photo("p_roof")]);
    steps.matchPhotosToSlots.mockRejectedValue(new Error("boom"));
    const response = await deliver({ visitId: "v_test", runId: "r_fail" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "failed" });
    expect((await events("r_fail")).at(-1)!.type).toBe("run_failed");
  });

  it("refuses calls without a valid Google token for the tasks account", async () => {
    const { app } = setup();
    const call = (headers: Record<string, string>) => app.request(RUN_TASK_PATH, { method: "POST", headers, body: "{}" });
    expect((await call({})).status).toBe(401);
    expect((await call({ Authorization: "Bearer forged" })).status).toBe(403);

    const other = new Hono();
    other.use("/internal/*", internalOnly({ config, google: google("someone@else.example") }));
    other.post(RUN_TASK_PATH, (c) => c.text("reached"));
    expect((await other.request(RUN_TASK_PATH, { method: "POST", headers: { Authorization: "Bearer good" } })).status).toBe(403);

    const off = new Hono();
    off.use("/internal/*", internalOnly({ config: testConfig(), google: google() }));
    off.post(RUN_TASK_PATH, (c) => c.text("reached"));
    expect((await off.request(RUN_TASK_PATH, { method: "POST", headers: { Authorization: "Bearer good" } })).status).toBe(404);
  });
});
