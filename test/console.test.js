import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.js";
test("unified console hides sample pages and protects real records and profile edits", async () => {
  const dir = mkdtempSync(join(tmpdir(), "console-"));
  process.env.RESEARCH_DATA_DIR = dir;
  process.env.DASHBOARD_STATE_FILE = join(dir, "dashboard-state");
  process.env.EMAIL_DEMO_KEY = "test-password";
  delete process.env.ENABLE_EXAMPLES;
  const app = createApp(),
    server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const malformed = await fetch(base + "/api/research/import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Demo-Key": "test-password",
      },
      body: "{bad",
    });
    assert.equal(malformed.status, 400);
    assert.equal(
      (await malformed.json()).error,
      "Request body must be valid JSON.",
    );
    const health = await fetch(base + "/health");
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    assert.match(await (await fetch(base)).text(), /Outreach workspace/i);
    for (const path of ["/data", "/templates", "/js/data.js", "/mcp"])
      assert.equal((await fetch(base + path)).status, 404);
    assert.equal((await fetch(base + "/api/research/history")).status, 401);
    const denied = await fetch(base + "/api/listProfiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"args":[]}',
    });
    assert.equal(denied.status, 401);
    const allowed = await fetch(base + "/api/listProfiles", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Demo-Key": "test-password",
      },
      body: '{"args":[]}',
    });
    assert.equal(allowed.status, 200);
    const config = await (
      await fetch(base + "/api/email-demo/cases", {
        headers: { "X-Demo-Key": "test-password" },
      })
    ).json();
    assert.deepEqual(config.cases, []);
    for (const [path, hash] of [
      ["/research", "#research"],
      ["/email-demo", "#emails"],
      ["/scoring-rules.html", "#profiles"],
    ]) {
      const r = await fetch(base + path, { redirect: "manual" });
      assert.equal(r.status, 302);
      assert.equal(r.headers.get("location"), "/" + hash);
    }
    const history = await (
      await fetch(base + "/api/research/history", {
        headers: { "X-Demo-Key": "test-password" },
      })
    ).json();
    assert.equal(history.records.length, 0);
  } finally {
    app.locals.researchRunner.close();
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
