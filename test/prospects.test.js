import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { researchRouter } from "../src/research/router.js";
import { ResearchStore } from "../src/research/store.js";
import { classifyResearch, prospectStatus } from "../src/research/prospects.js";
const make = (score = 60) => ({
  id: randomUUID(),
  input: { company: "Test company" },
  identity: "likely",
  facts: [],
  sources: [],
  warnings: [],
  created_at: new Date().toISOString(),
  prepared: {
    profile: {
      name: "Test",
      rules: {
        industry: { excluded: ["Gambling"] },
        thresholds: { queueMin: 40, strongMin: 70 },
      },
    },
    fit_score: { total: score },
    template: { id: "minimal" },
    company: {},
    outreach: {},
  },
  workflow: { stage: "review" },
});
test("fit grouping respects profile boundaries, exclusions and identity uncertainty", () => {
  for (const [score, group] of [
    [39, "poor"],
    [40, "needs_review"],
    [69, "needs_review"],
    [70, "strong"],
  ])
    assert.equal(classifyResearch(make(score)).group, group);
  const r = make(100);
  r.identity = "uncertain";
  assert.equal(classifyResearch(r).group, "needs_review");
  r.facts = [{ field: "industry", value: "Gambling" }];
  assert.equal(classifyResearch(r).group, "poor");
  assert.equal(prospectStatus({ workflow: { stage: "approved" } }), "pending");
  assert.equal(prospectStatus({ workflow: { stage: "rejected" } }), "rejected");
});
test("prospect decisions save without email, persist, export and remain independent of draft approval", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prospect-"));
  const router = researchRouter({ directory: dir, demoKey: "test" });
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const request = (path, body) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Demo-Key": "test" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  try {
    const r = make();
    router.store.write(r);
    const second = make(20);
    router.store.write(second);
    assert.equal(
      (
        await fetch(base + `/records/${r.id}/prospect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "saved" }),
        })
      ).status,
      401,
    );
    const save = await request(`/records/${r.id}/prospect`, {
      status: "saved",
      notes: "Contact next quarter",
      follow_up: "2027-01-15",
    });
    assert.equal(save.status, 200);
    let record = await save.json();
    assert.equal(record.workflow.stage, "review");
    assert.equal(record.workflow.prospect_status, "saved");
    assert.equal(
      new ResearchStore(dir).read(r.id).workflow.prospect_notes,
      "Contact next quarter",
    );
    const exported = await (
      await request("/export?format=json&prospect_status=saved")
    ).json();
    assert.equal(exported.records.length, 1);
    assert.equal(exported.records[0].id, r.id);
    const csv = await (
      await request("/export?format=csv&prospect_status=saved")
    ).text();
    assert.match(csv, /Follow-up date/);
    assert.match(csv, /2027-01-15/);
    assert.equal(
      (
        await request(`/records/${r.id}/prospect`, {
          status: "saved",
          follow_up: "2027-02-30",
        })
      ).status,
      400,
    );
    record.workflow.stage = "approved";
    record.workflow.draft = { subject: "Hello", body: "A preserved draft" };
    router.store.write(record);
    await request(`/records/${r.id}/prospect`, {
      status: "rejected",
      notes: "Not suitable",
    });
    record = router.store.read(r.id);
    assert.equal(record.workflow.stage, "approved");
    assert.equal(record.workflow.draft.body, "A preserved draft");
    await request(`/records/${r.id}/stage`, { stage: "review" });
    await request(`/records/${r.id}/prospect`, { status: "rejected" });
    assert.equal(
      (
        await request(`/records/${r.id}/draft`, {
          subject: "No",
          body: "Cannot edit rejected companies",
        })
      ).status,
      409,
    );
    assert.ok(
      router
        .brief(r.id)
        .email_status.reasons.includes("Company was rejected in review."),
    );
    await request(`/records/${r.id}/prospect`, {
      status: "pending",
      notes: "Reconsider",
    });
    assert.equal(prospectStatus(router.store.read(r.id)), "pending");
    const legacy = make();
    legacy.workflow.stage = "rejected";
    router.store.write(legacy);
    await request(`/records/${legacy.id}/prospect`, { status: "saved" });
    assert.equal(router.store.read(legacy.id).workflow.stage, "review");
    const history = await (await request("/history")).json();
    assert.equal(
      history.records.find((x) => x.id === r.id).classification.group,
      "needs_review",
    );
  } finally {
    router.runner.close();
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
