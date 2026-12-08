import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import vm from "node:vm";
import {
  validateFindings,
  prepareResearch,
  researchBrief,
} from "../src/research/engine.js";
import { recoverEmailFacts, contactOptions } from "../src/research/contacts.js";
import {
  previewUpdates,
  digest as digestForTest,
} from "../src/research/updates.js";
import { importCSV } from "../src/research/import.js";
import { researchRouter } from "../src/research/router.js";
import { ResearchStore, csvExport } from "../src/research/store.js";
import { parse } from "csv-parse/sync";
const ctx = { window: {} };
vm.runInNewContext(
  readFileSync(new URL("../public/js/data.js", import.meta.url), "utf8"),
  ctx,
);
const profile = {
  id: "default",
  name: "Default",
  rules: JSON.parse(JSON.stringify(ctx.window.SampleData.rules)),
};
const fixture = () => {
  const r = {
    id: randomUUID(),
    input: { company: "Example, Inc.", website: "https://www.example.com/" },
    facts: [],
    sources: [
      {
        id: "S1",
        url: "https://example.com/contact",
        title: "Contact",
        text: "Example business contact: info@example.com. Jane Doe, Director: jane@example.com.",
      },
    ],
    identity: "likely",
    identity_notes: "Confirmed website",
    warnings: [],
    created_at: new Date().toISOString(),
    workflow: {
      stage: "approved",
      prospect_status: "saved",
      prospect_notes: "Keep these notes",
      follow_up: "2027-01-15",
      draft: { subject: "Existing draft", body: "Keep this text" },
      review: { email_verified: true, no_opt_out: true },
    },
  };
  r.prepared = prepareResearch(r, profile);
  return r;
};
test("literal source recovery keeps general emails, excludes third parties, invents no links and is idempotent", () => {
  const r = fixture();
  const facts = recoverEmailFacts(
    [
      ...r.sources,
      { id: "bad", url: "https://other.com", text: "fake@example.com" },
    ],
    r.input,
    [],
  );
  assert.deepEqual(
    facts.map((f) => f.value),
    ["info@example.com", "jane@example.com"],
  );
  assert.ok(facts.every((f) => f.person === ""));
  assert.equal(recoverEmailFacts(r.sources, r.input, facts).length, 0);
  const result = validateFindings(
    {
      identity: "likely",
      identity_notes: "",
      facts: [
        {
          field: "email",
          value: "jane@example.com",
          quote: "jane@example.com",
          source: "S1",
          person: "Jane Doe",
        },
        {
          field: "role",
          value: "Director",
          quote: "Jane Doe, Director: jane@example.com",
          source: "S1",
          person: "Jane Doe",
        },
      ],
    },
    r.sources,
  );
  assert.equal(result.facts[0].person, "");
  assert.equal(result.facts[1].person, "Jane Doe");
});
test("CSV previews normalize names/domains, keep blanks, flag ambiguity and do not create records", () => {
  const r = fixture();
  const csv =
    "Company Name,Website,Full Name,Job Title,Email,Phone,Industry\nExample Inc,http://example.com/contact,Jane Doe,Director,JANE@example.com,555-0101,Construction\nUnknown,unknown.test,A Person,CEO,a@unknown.test,,\nExample Inc,wrong.test,,,,,";
  const p = previewUpdates(importCSV(csv).companies, [r]);
  assert.equal(p.counts.updated, 1);
  assert.equal(p.counts.unmatched, 1);
  assert.equal(p.counts.ambiguous, 1);
  const updated = p.proposed[0];
  assert.deepEqual(updated.facts, r.facts);
  assert.deepEqual(updated.sources[0], r.sources[0]);
  assert.deepEqual(updated.workflow.draft, r.workflow.draft);
  assert.equal(updated.workflow.prospect_notes, r.workflow.prospect_notes);
  assert.equal(updated.workflow.prospect_status, "saved");
  assert.deepEqual(updated.prepared.profile, r.prepared.profile);
  assert.equal(r.input.imported, undefined);
  assert.equal(contactOptions(updated)[0].email, "jane@example.com");
  assert.equal(contactOptions(updated)[0].verified, false);
  const repeat = previewUpdates(importCSV(csv).companies, [updated]);
  assert.equal(repeat.counts.updated, 0);
  assert.equal(repeat.counts.duplicate, 1);
  const other = fixture();
  assert.equal(
    previewUpdates(
      importCSV("Company,Website\nExample Inc,example.com").companies,
      [r, other],
    ).counts.ambiguous,
    1,
  );
});
test("local contact CRUD, recovery, CSV preview/confirm, exports, stale guards and persistence make zero research calls", async () => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-"));
  let calls = 0;
  const router = researchRouter({
    directory: dir,
    demoKey: "secret",
    getProfile: async () => profile,
    researchImpl: async () => {
      calls++;
      throw new Error("Paid path must never run");
    },
  });
  const r = fixture();
  router.store.write(r);
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const req = async (path, body, key = "secret") => {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + path,
      {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", "X-Demo-Key": key },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    );
    return { status: res.status, data: await res.json() };
  };
  try {
    assert.equal(
      (
        await req(
          "/records/" + r.id + "/contacts",
          { action: "add", contact: {} },
          "",
        )
      ).status,
      401,
    );
    const base = "/records/" + r.id;
    const first = await req(base + "/contacts", {
      action: "add",
      contact: {
        name: "Jane Doe",
        role: "Director",
        email: "jane@example.com",
        phone: "555",
        notes: "Business card",
      },
    });
    assert.equal(first.status, 200);
    let saved = first.data;
    const cid = saved.manual_contacts[0].id;
    assert.equal(saved.contacts[0].origins[0], "manual");
    assert.deepEqual(saved.workflow.draft, r.workflow.draft);
    assert.equal(
      researchBrief(
        saved,
        {},
        {
          contact_name: "Jane Doe",
          email: "jane@example.com",
          identity_confirmed: true,
          no_opt_out: true,
        },
      ).email_status.eligible_for_email,
      false,
    );
    assert.equal(
      researchBrief(
        saved,
        {},
        {
          contact_name: "Jane Doe",
          email: "jane@example.com",
          identity_confirmed: true,
          no_opt_out: true,
          email_verified: true,
        },
      ).email_status.eligible_for_email,
      true,
    );
    assert.equal(
      (
        await req(base + "/contacts", {
          action: "add",
          contact: {
            name: "Jane Doe",
            role: "Director",
            email: "jane@example.com",
          },
        })
      ).status,
      400,
    );
    saved.workflow.review = {
      contact_name: "Jane Doe",
      email: "jane@example.com",
      identity_confirmed: true,
      email_verified: true,
      no_opt_out: true,
    };
    router.store.write(saved);
    const edit = await req(base + "/contacts", {
      action: "edit",
      id: cid,
      contact: { name: "Jane Doe", role: "VP", email: "new@example.com" },
    });
    assert.equal(edit.data.workflow.review.email_verified, false);
    assert.equal(edit.data.workflow.stage, "draft");
    assert.deepEqual(edit.data.workflow.draft, r.workflow.draft);
    assert.equal((await req(base + "/recover-contacts", {})).data.added, 2);
    assert.equal((await req(base + "/recover-contacts", {})).data.added, 0);
    const csv =
      "Company,Website,Full Name,Job Title,Email,Phone,Industry,Source or notes\nExample Inc,example.com,Sam Roe,Manager,sam@example.com,123,Construction,Directory\nExample Inc,https://www.example.com/,Alex Roe,Owner,alex@example.com,456,,Team page";
    const preview = await req("/updates/preview", { csv });
    assert.equal(preview.data.counts.updated, 1);
    assert.equal(
      (await req(base)).data.contacts.some((c) => c.name === "Sam Roe"),
      false,
    );
    const confirmed = await req("/updates/confirm", {
      token: preview.data.token,
    });
    assert.equal(confirmed.data.updated, 1);
    assert.equal(
      (await req("/updates/confirm", { token: preview.data.token })).status,
      409,
    );
    saved = (await req(base)).data;
    assert.ok(saved.contacts.some((c) => c.name === "Sam Roe"));
    assert.ok(saved.contacts.some((c) => c.name === "Alex Roe"));
    assert.deepEqual(saved.workflow.draft, r.workflow.draft);
    assert.equal(saved.workflow.prospect_status, "saved");
    assert.equal(saved.workflow.prospect_notes, "Keep these notes");
    assert.ok(saved.prepared.selection.score > r.prepared.selection.score);
    const rows = parse(csvExport([saved]), { columns: true, bom: true });
    assert.ok(
      rows.some(
        (x) => x.Contact === "Jane Doe" && x.Email === "new@example.com",
      ),
    );
    assert.ok(
      rows.some((x) => x.Contact === "Sam Roe" && x["Job Title"] === "Manager"),
    );
    assert.equal(
      (await req("/export?format=json")).data.records[0].manual_contacts[0]
        .name,
      "Jane Doe",
    );
    assert.equal(new ResearchStore(dir).read(r.id).manual_contacts[0].id, cid);
    const stale = await req("/updates/preview", {
      csv: csv.replace("Sam Roe", "New Person"),
    });
    saved.workflow.prospect_notes = "New decision";
    router.store.write(saved);
    assert.equal(
      (await req("/updates/confirm", { token: stale.data.token })).status,
      409,
    );
    const deleted = await req(base + "/contacts", {
      action: "remove",
      id: cid,
    });
    assert.equal(deleted.data.manual_contacts.length, 0);
    assert.deepEqual(deleted.data.workflow.draft, r.workflow.draft);
    assert.equal(calls, 0);
    assert.equal(router.store.all().length, 1);
  } finally {
    router.runner.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("generation refuses to overwrite a company changed while the provider was running", () => {
  const dir = mkdtempSync(join(tmpdir(), "draft-version-"));
  const router = researchRouter({
    directory: dir,
    demoKey: "secret",
    getProfile: async () => profile,
    researchImpl: async () => {
      throw new Error("No paid requests");
    },
  });
  try {
    const r = fixture();
    r.workflow.stage = "review";
    router.store.write(r);
    const initial = router.brief(r.id, {}, {});
    assert.equal(initial.record_version, digestForTest(r));
    const changed = router.store.read(r.id);
    changed.workflow.prospect_notes = "New notes";
    router.store.write(changed);
    assert.throws(
      () =>
        router.saveGenerated(
          r.id,
          { subject: "Stale draft", body: "Old content" },
          {},
          {},
          initial.record_version,
        ),
      (e) => e.code === "STALE_RESEARCH",
    );
    assert.equal(router.store.read(r.id).workflow.prospect_notes, "New notes");
    assert.deepEqual(router.store.read(r.id).workflow.draft, r.workflow.draft);
  } finally {
    router.runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
