import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  ResearchStore,
  BatchRunner,
  csvExport,
  deduplicateInputs,
} from "../src/research/store.js";
const delay = () => new Promise((r) => setTimeout(r, 2));
async function until(fn) {
  for (let i = 0; i < 1000; i++) {
    if (fn()) return;
    await delay();
  }
  throw new Error("Condition timed out");
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "batch-"));
  return { dir, store: new ResearchStore(dir) };
}
const profile = {
  id: "profile",
  name: "Manufacturing",
  rules: { weights: { industry: 50 } },
};
const makeRecord = (input) => ({
  input,
  facts: [],
  sources: [],
  created_at: new Date().toISOString(),
  identity: "uncertain",
});
const prepare = () => ({
  profile,
  fit_score: { total: 20 },
  template: { id: "minimal" },
});
test("100-company batch limits concurrency, saves successful results, and retries only failures", async () => {
  const { dir, store } = fixture();
  let running = 0,
    max = 0;
  const calls = new Map();
  const runner = new BatchRunner({
    store,
    prepare,
    concurrency: 2,
    research: async (input) => {
      running++;
      max = Math.max(max, running);
      calls.set(input.company, (calls.get(input.company) || 0) + 1);
      await delay();
      running--;
      if (input.company === "Company 17" && calls.get(input.company) === 1)
        throw new Error("Research AI temporary failure");
      return makeRecord(input);
    },
  });
  try {
    const b = runner.create(
      Array.from({ length: 100 }, (_, i) => ({ company: "Company " + i })),
      profile,
      "Hundred",
    );
    await runner.idle();
    let saved = store.read(b.id, true);
    assert.equal(saved.status, "completed");
    assert.equal(max, 2);
    assert.equal(store.all().length, 99);
    assert.equal(saved.jobs.filter((j) => j.status === "failed").length, 1);
    runner.control(b.id, "retry");
    await runner.idle();
    assert.equal(store.all().length, 100);
    assert.equal(calls.get("Company 17"), 2);
    assert.equal(calls.get("Company 1"), 1);
    assert.equal(store.all()[0].workflow.stage, "review");
    assert.equal(store.read(b.id, true).profile.name, "Manufacturing");
  } finally {
    runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("pause stops new jobs, resume preserves successes, cancellation saves in-flight work", async () => {
  const { dir, store } = fixture();
  let releases = [];
  const runner = new BatchRunner({
    store,
    prepare,
    concurrency: 1,
    research: (input) =>
      new Promise((resolve) => releases.push(() => resolve(makeRecord(input)))),
  });
  try {
    const b = runner.create(
      [{ company: "A" }, { company: "B" }, { company: "C" }],
      profile,
    );
    await until(() => releases.length === 1);
    runner.control(b.id, "pause");
    releases.shift()();
    await runner.idle();
    assert.equal(
      store.read(b.id, true).jobs.filter((j) => j.status === "pending").length,
      2,
    );
    runner.control(b.id, "resume");
    await until(() => releases.length === 1);
    runner.control(b.id, "cancel");
    releases.shift()();
    await runner.idle();
    const jobs = store.read(b.id, true).jobs;
    assert.equal(jobs.filter((j) => j.status === "succeeded").length, 2);
    assert.equal(jobs.filter((j) => j.status === "cancelled").length, 1);
    assert.equal(store.all().length, 2);
  } finally {
    runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("restart pauses paid work, recovers saved results, and does not repeat successful jobs", async () => {
  const { dir, store } = fixture();
  const done = randomUUID(),
    pending = randomUUID(),
    id = randomUUID();
  store.write({
    ...makeRecord({ company: "Done" }),
    id: done,
    prepared: prepare(),
  });
  store.write(
    {
      id,
      created_at: new Date().toISOString(),
      name: "Recovery",
      profile,
      status: "running",
      jobs: [
        {
          id: done,
          input: { company: "Done" },
          status: "running",
          attempts: 1,
        },
        {
          id: pending,
          input: { company: "Pending" },
          status: "running",
          attempts: 1,
        },
      ],
    },
    true,
  );
  let calls = 0;
  const runner = new BatchRunner({
    store,
    prepare,
    research: async (input) => {
      calls++;
      return makeRecord(input);
    },
  });
  try {
    const recovered = store.read(id, true);
    assert.equal(recovered.status, "paused");
    assert.equal(recovered.jobs[0].status, "succeeded");
    assert.equal(recovered.jobs[1].status, "pending");
    await delay();
    assert.equal(calls, 0);
    runner.control(id, "resume");
    await runner.idle();
    assert.equal(calls, 1);
    assert.equal(store.all().length, 2);
  } finally {
    runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("deduplication retains contact hints and exports neutralize spreadsheet formulas", () => {
  const input = deduplicateInputs([
    { company: " Acme ", email: "a@acme.test" },
    { company: "acme", email: "b@acme.test" },
    { company: "acme", website: "other.test" },
  ]);
  assert.equal(input.length, 2);
  assert.equal(input[0].imported[0].email, "b@acme.test");
  const csv = csvExport([
    { ...makeRecord({ company: "=1+1" }), id: "id", prepared: prepare() },
  ]);
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.startsWith("\uFEFF"));
});

test("graceful shutdown pauses pending jobs and saves in-flight work without scheduling another request", async () => {
  const { dir, store } = fixture();
  let release;
  let calls = 0;
  const runner = new BatchRunner({
    store,
    prepare,
    concurrency: 1,
    research: (input) => {
      calls++;
      return new Promise((resolve) => {
        release = () => resolve(makeRecord(input));
      });
    },
  });
  try {
    const batch = runner.create(
      [{ company: "In flight" }, { company: "Pending" }],
      profile,
    );
    await until(() => !!release);
    const drained = runner.shutdown();
    assert.equal(store.read(batch.id, true).status, "paused");
    release();
    await drained;
    assert.equal(calls, 1);
    assert.equal(store.all().length, 1);
    const saved = store.read(batch.id, true);
    assert.equal(saved.jobs[0].status, "succeeded");
    assert.equal(saved.jobs[1].status, "pending");
  } finally {
    runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
