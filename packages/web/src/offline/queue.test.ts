import { describe, expect, it } from "vitest";
import { classify, createOutbox, describeJobs, SendError, type Job, type JobStore, type QueuedJob } from "./queue";

function memoryStore(initial: QueuedJob[] = []): JobStore & { rows: Map<string, QueuedJob> } {
  const rows = new Map(initial.map((entry) => [entry.id, entry]));
  return {
    rows,
    all: async () => [...rows.values()],
    put: async (entry) => void rows.set(entry.id, entry),
    remove: async (id) => void rows.delete(id),
  };
}

const file = { name: "a.jpg", type: "image/jpeg", bytes: new ArrayBuffer(4) };
const photo = (visitId = "v_1"): Job => ({ kind: "photo", visitId, file });
const edit = (itemId: string, text: string, visitId = "v_1"): Job => ({ kind: "edit", visitId, itemId, edit: { type: "Freetext", text } });

function setup(send: (job: Job) => Promise<void>, store = memoryStore()) {
  let id = 0;
  let clock = 1000;
  const sentJobs: Job[] = [];
  const outbox = createOutbox({
    store,
    send: async (job) => {
      await send(job);
      sentJobs.push(job);
    },
    now: () => clock++,
    newId: () => `j${++id}`,
  });
  return { outbox, store, sentJobs };
}

describe("outbox", () => {
  it("keeps jobs while offline and sends them in order once the server answers", async () => {
    let online = false;
    const { outbox, store, sentJobs } = setup(async () => {
      if (!online) throw new SendError(0, "offline");
    });
    await outbox.add(photo());
    await outbox.add(edit("i1", "hello"));
    await outbox.add({ kind: "voiceNote", visitId: "v_1", itemId: "i2", file });
    await outbox.sync();
    expect(sentJobs).toHaveLength(0);
    expect(store.rows.size).toBe(3);
    expect(outbox.getState().jobs.every((entry) => entry.error === undefined)).toBe(true);

    online = true;
    await outbox.sync();
    expect(sentJobs.map((job) => job.kind)).toEqual(["photo", "edit", "voiceNote"]);
    expect(store.rows.size).toBe(0);
    expect(outbox.getState()).toMatchObject({ jobs: [], syncing: false, sent: 3 });
  });

  it("survives a restart: jobs are read back from the store", async () => {
    const store = memoryStore();
    await setup(async () => undefined, store).outbox.add(photo());
    const { outbox, sentJobs } = setup(async () => undefined, store);
    await outbox.sync();
    expect(sentJobs).toHaveLength(1);
  });

  it("stops the pass at the first network failure, so nothing is sent out of order", async () => {
    let calls = 0;
    const { outbox, sentJobs } = setup(async () => {
      if (++calls === 2) throw new SendError(0, "offline");
    });
    await outbox.add(photo());
    await outbox.add(photo());
    await outbox.add(photo());
    await outbox.sync();
    expect(sentJobs).toHaveLength(1);
    expect(outbox.getState().jobs).toHaveLength(2);
  });

  it("keeps everything when the sign-in ran out", async () => {
    const { outbox } = setup(async () => {
      throw new SendError(401, "sign in");
    });
    await outbox.add(edit("i1", "a"));
    await outbox.sync();
    expect(outbox.getState().jobs).toMatchObject([{ attempts: 0 }]);
    expect(outbox.getState().jobs[0]!.error).toBeUndefined();
  });

  it("marks a job the server turns down as failed and goes on with the rest", async () => {
    const { outbox, sentJobs } = setup(async (job) => {
      if (job.kind === "photo") throw new SendError(400, "Not an image.");
    });
    await outbox.add(photo());
    await outbox.add(edit("i1", "a"));
    await outbox.sync();
    expect(sentJobs.map((job) => job.kind)).toEqual(["edit"]);
    const [failed] = outbox.getState().jobs;
    expect(failed).toMatchObject({ error: "Not an image.", attempts: 1 });

    // A failed job is not sent again by itself.
    await outbox.sync();
    expect(outbox.getState().jobs).toHaveLength(1);
    // Until the person asks for it, or throws it away.
    await outbox.retry(failed!.id);
    expect(outbox.getState().jobs[0]!.error).toBeUndefined();
    await outbox.discard(failed!.id);
    expect(outbox.getState().jobs).toHaveLength(0);
  });

  it("holds back one visit when the server is busy, and still sends the other visit's jobs", async () => {
    let busy = true;
    const { outbox, sentJobs } = setup(async (job) => {
      if (job.visitId === "v_1" && busy) throw new SendError(409, "A run is in progress.");
    });
    await outbox.add({ kind: "run", visitId: "v_1" });
    await outbox.add(edit("i1", "a", "v_1"));
    await outbox.add(edit("i1", "b", "v_2"));
    await outbox.sync();
    expect(sentJobs).toEqual([edit("i1", "b", "v_2")]);
    expect(outbox.getState().jobs.map((entry) => entry.job.kind)).toEqual(["run", "edit"]);
    expect(outbox.getState().jobs.every((entry) => entry.error === undefined)).toBe(true);

    busy = false;
    await outbox.sync();
    expect(outbox.getState().jobs).toHaveLength(0);
  });

  it("replaces a waiting edit of the same item with the newer one", async () => {
    const { outbox, sentJobs } = setup(async () => undefined);
    await outbox.add(edit("i1", "first"));
    await outbox.add(edit("i2", "other"));
    await outbox.add(edit("i1", "second"));
    await outbox.sync();
    expect(sentJobs).toEqual([edit("i2", "other"), edit("i1", "second")]);
  });

  it("queues one run per visit and sends it after the photos that came later", async () => {
    const { outbox, sentJobs } = setup(async () => undefined);
    await outbox.add(photo());
    await outbox.add({ kind: "run", visitId: "v_1" });
    await outbox.add({ kind: "run", visitId: "v_1" });
    await outbox.add(photo());
    await outbox.add({ kind: "transcript", visitId: "v_1", transcript: {} });
    await outbox.sync();
    expect(sentJobs.map((job) => job.kind)).toEqual(["photo", "photo", "transcript", "run"]);
  });

  it("sends a job that was added while a pass was running", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    const { outbox, sentJobs } = setup(async () => {
      if (first) {
        first = false;
        await gate;
      }
    });
    await outbox.add(photo());
    const pass = outbox.sync();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await outbox.add(edit("i1", "late"));
    await outbox.sync();
    release();
    await pass;
    expect(sentJobs.map((job) => job.kind)).toEqual(["photo", "edit"]);
  });

  it("tells subscribers about every change", async () => {
    const { outbox } = setup(async () => undefined);
    let calls = 0;
    const stop = outbox.subscribe(() => calls++);
    await outbox.add(photo());
    await outbox.sync();
    expect(calls).toBeGreaterThanOrEqual(3);
    stop();
  });
});

describe("classify", () => {
  it("sorts failures into what to do next", () => {
    expect(classify(new SendError(0, ""))).toBe("offline");
    expect(classify(new SendError(401, ""))).toBe("sign_in");
    for (const status of [408, 409, 429, 500, 503]) expect(classify(new SendError(status, ""))).toBe("later");
    for (const status of [400, 404, 413, 422]) expect(classify(new SendError(status, ""))).toBe("rejected");
    expect(classify(new Error("bug"))).toBe("rejected");
  });
});

describe("describeJobs", () => {
  const entry = (job: Job, index: number): QueuedJob => ({ id: String(index), order: index, createdAt: index, attempts: 0, job });
  it("counts by what the person made", () => {
    const jobs = [photo(), { kind: "slotPhoto", visitId: "v_1", itemId: "i", partId: "p", file } as Job, edit("i1", "a"), { kind: "voiceNote", visitId: "v_1", file } as Job, { kind: "run", visitId: "v_1" } as Job].map(entry);
    expect(describeJobs(jobs)).toBe("2 photos, 1 answer and 1 voice note");
    expect(describeJobs([entry(photo(), 0)])).toBe("1 photo");
    expect(describeJobs([entry({ kind: "run", visitId: "v_1" }, 0)])).toBe("the checklist run");
    expect(describeJobs([])).toBe("");
  });
});
