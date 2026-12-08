import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import vm from "node:vm";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importCSV } from "../src/research/import.js";
import {
  research,
  validateFindings,
  prepareResearch,
  researchBrief,
} from "../src/research/engine.js";
import { citationSources, searchCompany } from "../src/research/search.js";
import { researchRouter } from "../src/research/router.js";
import { emailDemoRouter } from "../src/email-demo.js";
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
const fact = (field, value, person = "") => ({
  field,
  value,
  person,
  source: "S1",
  quote: value,
});
const fixture = () => ({
  input: { company: "Example", email: "team@example.com" },
  facts: [
    fact("industry", profile.rules.industry.tier1[0]),
    fact("employees", "100"),
    fact("contact_name", "Maya"),
    fact("role", "Operations", "Maya"),
    fact("email", "team@example.com"),
  ],
  sources: [
    {
      id: "S1",
      url: "https://example.com",
      title: "Example",
      text:
        "100 Maya Operations team@example.com " +
        profile.rules.industry.tier1[0],
    },
  ],
  identity: "likely",
  identity_notes: "Review match",
  warnings: [],
  created_at: new Date().toISOString(),
  elapsed_seconds: 1,
});
test("Apollo CSV supports BOM, quotes, multiline fields, merging, mapping and suppression", () => {
  const r = importCSV(
    '\uFEFFCompany Name,Email,First Name,Last Name,Email Opt Out,Keywords\r\n"Example, Inc",a@example.com,Maya,A,yes,"one\ntwo"\r\n"Example, Inc",b@example.com,Alex,B,no,three',
  );
  assert.equal(r.companies.length, 1);
  assert.equal(r.companies[0].imported.length, 2);
  assert.equal(r.companies[0].imported[0].opt_out, "yes");
  assert.equal(r.companies[0].imported[0].name, "Maya A");
  assert.equal(
    importCSV("Account,Mail\nExample,a@example.com", {
      company: "Account",
      email: "Mail",
    }).companies[0].email,
    "a@example.com",
  );
  assert.equal(
    importCSV("Company,Email\nExample,a@example.com", { email: "" })
      .companies[0].email,
    "",
  );
  assert.equal(importCSV("Unmapped\nExample").companies.length, 0);
  assert.throws(() => importCSV("Company,Company\na,b"), /duplicate/);
  assert.equal(importCSV("Company,Email\n,a@example.com").errors.length, 1);
});
test("evidence validation rejects fabricated quotes, values and source IDs", () => {
  const r = validateFindings(
    {
      identity: "uncertain",
      identity_notes: "",
      facts: [
        fact("employees", "100"),
        fact("employees", "999"),
        { ...fact("phone", "100"), source: "S9" },
        { ...fact("email", "invented@example.com"), quote: "100" },
      ],
    },
    [{ id: "S1", text: "100 employees" }],
  );
  assert.equal(r.facts.length, 1);
  assert.equal(r.warnings.length, 3);
});
test("research uses only OpenRouter for search and extraction with bounded tool use", async () => {
  let searches = 0,
    extractions = 0;
  const result = await research(
    { company: "Example" },
    {
      aiKey: "one-key",
      model: "vendor/model",
      fetchImpl: async (url, o) => {
        assert.equal(new URL(url).hostname, "openrouter.ai");
        assert.equal(o.headers.Authorization, "Bearer one-key");
        const body = JSON.parse(o.body);
        if (url.endsWith("/responses")) {
          searches++;
          assert.equal(body.max_tool_calls, 3);
          assert.equal(body.tools[0].type, "openrouter:web_search");
          assert.equal(body.tools[0].parameters.engine, "exa");
          assert.equal(body.tools[0].parameters.max_uses, 3);
          return Response.json({
            status: "completed",
            model: "vendor/model",
            usage: { server_tool_use_details: { web_search_requests: 2 } },
            output: [
              {
                type: "message",
                content: [
                  {
                    type: "output_text",
                    text: "A summary is not evidence.",
                    annotations: [
                      {
                        type: "url_citation",
                        url: "https://example.com",
                        title: "Example",
                        content: "Example has 100 employees.",
                      },
                    ],
                  },
                ],
              },
            ],
          });
        }
        extractions++;
        assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
        assert.equal(body.provider.require_parameters, true);
        assert.equal(body.tools, undefined);
        return Response.json({
          model: "vendor/model",
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  identity: "likely",
                  identity_notes: "Company page",
                  facts: [fact("employees", "100")],
                }),
              },
            },
          ],
        });
      },
    },
  );
  assert.equal(searches, 1);
  assert.equal(extractions, 1);
  assert.equal(result.sources.length, 1);
  assert.equal(result.facts[0].value, "100");
  assert.equal(result.search_provider, "openrouter");
  assert.equal(
    result.search_usage.server_tool_use_details.web_search_requests,
    2,
  );
  await assert.rejects(
    () => research({ company: "Example" }, { aiKey: "" }),
    /OPENROUTER_API_KEY/,
  );
  await assert.rejects(
    () =>
      research(
        { company: "Example" },
        {
          aiKey: "x",
          fetchImpl: async () =>
            new Response("secret upstream", { status: 401 }),
        },
      ),
    /401/,
  );
});
test("citation parser accepts nested and flat excerpts, merges URLs and rejects unsafe or empty sources", () => {
  const sources = citationSources({
    output: [
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text: "Invented facts are not evidence.",
            annotations: [
              {
                type: "url_citation",
                url: "https://example.com",
                content: "First excerpt",
              },
              {
                type: "url_citation",
                url_citation: {
                  url: "https://example.com",
                  content: "Second excerpt",
                },
              },
              {
                type: "url_citation",
                url: "javascript:alert(1)",
                content: "Bad",
              },
              {
                type: "url_citation",
                url: "https://missing.example",
                title: "No content",
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(sources.length, 1);
  assert.match(sources[0].text, /First excerpt/);
  assert.match(sources[0].text, /Second excerpt/);
  assert.ok(!sources[0].text.includes("Invented"));
});
test("OpenRouter missing excerpts and incomplete searches block extraction without silent fallback", async () => {
  for (const data of [
    { status: "completed", output: [] },
    { status: "incomplete", output: [] },
    { status: "completed", error: { message: "private detail" } },
  ]) {
    let calls = 0;
    await assert.rejects(
      () =>
        research(
          { company: "Example" },
          {
            aiKey: "x",
            fetchImpl: async () => {
              calls++;
              return Response.json(data);
            },
          },
        ),
      /source excerpts|did not complete/,
    );
    assert.equal(calls, 1);
  }
});
test("scores use profile rules without converting news to intent; drafting requires review and respects suppression", () => {
  const r = fixture();
  r.prepared = prepareResearch(r, profile);
  r.id = "test";
  assert.equal(r.prepared.fit_score.parts.interest.score, 0);
  assert.equal(researchBrief(r).email_status.eligible_for_email, false);
  const review = {
    identity_confirmed: true,
    email_verified: true,
    no_opt_out: true,
    email: "team@example.com",
    contact_name: "Maya",
  };
  assert.equal(
    researchBrief(r, {}, review).email_status.eligible_for_email,
    true,
  );
  assert.equal(
    researchBrief(r, {}, { ...review, email: "fake@example.com" }).email_status
      .eligible_for_email,
    false,
  );
  r.input.imported = [{ opt_out: "yes" }];
  assert.equal(
    researchBrief(r, {}, review).email_status.eligible_for_email,
    false,
  );
  r.facts = [fact("employees", "50-100")];
  assert.equal(
    prepareResearch(r, profile).fit_score.parts.size.score,
    profile.rules.size.lowScore,
  );
});
test("research records are protected, persist across router restart, and feed the existing generator", async () => {
  const dir = mkdtempSync(join(tmpdir(), "research-"));
  let server, runner;
  async function start() {
    const app = express();
    app.use(express.json());
    const router = researchRouter({
      demoKey: "secret",
      directory: dir,
      getProfile: async () => profile,
      researchImpl: async (input) => ({ ...fixture(), input }),
    });
    runner = router.runner;
    app.use("/research", router);
    app.use(
      "/email",
      emailDemoRouter({
        demoKey: "secret",
        apiKey: "test",
        openrouterKey: "",
        resolveResearchBrief: router.brief,
        saveResearchDraft: router.saveGenerated,
        fetchImpl: async () =>
          Response.json({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    subject: "Hello",
                    body: "Hello Maya",
                    unresolved_fields: [],
                    review_notes: [],
                  }),
                },
              },
            ],
          }),
      }),
    );
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  }
  const stop = async () => {
    await runner.idle();
    runner.close();
    await new Promise((r) => server.close(r));
  };
  const req = async (path, body, key = "secret") => {
    const r = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Demo-Key": key },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: await r.json() };
  };
  await start();
  try {
    assert.equal((await req("/research/history", undefined, "")).status, 401);
    const result = await req("/research/batches", {
      inputs: [{ company: "Example", email: "team@example.com" }],
      profile_id: "default",
    });
    assert.equal(result.status, 202);
    const id = result.data.jobs[0].id;
    await runner.idle();
    await stop();
    await start();
    assert.equal((await req("/research/history")).data.records.length, 1);
    assert.equal(
      (await req("/research/records/" + id)).data.input.company,
      "Example",
    );
    assert.equal(
      (await req("/email/brief", { research_id: id }, "")).status,
      401,
    );
    assert.equal(
      (await req("/email/generate", { research_id: id })).status,
      409,
    );
    const generated = await req("/email/generate", {
      research_id: id,
      review: {
        identity_confirmed: true,
        email_verified: true,
        no_opt_out: true,
        email: "team@example.com",
        contact_name: "Maya",
      },
    });
    assert.equal(generated.status, 200);
    assert.equal(generated.data.body, "Hello Maya");
    assert.equal(
      (await req("/research/records/" + id)).data.workflow.stage,
      "draft",
    );
    assert.equal(
      (await req("/research/records/" + id + "/stage", { stage: "approved" }))
        .status,
      200,
    );
    assert.equal(
      (
        await req("/research/records/" + id + "/draft", {
          subject: "x",
          body: "x",
        })
      ).status,
      409,
    );
    await req("/research/records/" + id + "/stage", { stage: "review" });
    const changed = await req("/research/records/" + id + "/review", {
      review: { email: "team@example.com" },
      sender: {},
    });
    assert.equal(changed.data.record.workflow.draft.body, "Hello Maya");
    assert.equal(changed.data.record.workflow.draft_requires_review, true);
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
