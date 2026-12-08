// Workspace mutations stay local unless a batch explicitly invokes research. Preserve contact verification and prospect decisions across every write.
import { prospectStatus, classifyResearch } from "./prospects.js";
import express from "express";
import { z } from "zod";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { importCSV } from "./import.js";
import { research, prepareResearch, researchBrief } from "./engine.js";
import { ResearchStore, BatchRunner, csvExport } from "./store.js";
import {
  contactOptions,
  effectiveFacts,
  upsertManualContact,
  removeManualContact,
  recoverEmailFacts,
} from "./contacts.js";
import { previewUpdates, digest } from "./updates.js";
const inputSchema = z.object({
  company: z.string().trim().min(1).max(200),
  email: z.union([z.string().email().max(320), z.literal("")]).optional(),
  website: z.string().max(500).optional(),
  imported: z
    .array(z.record(z.string(), z.string().max(2000)))
    .max(500)
    .optional(),
});
const reviewSchema = z.object({
  contact_name: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  identity_confirmed: z.boolean().optional(),
  email_verified: z.boolean().optional(),
  no_opt_out: z.boolean().optional(),
});
const senderSchema = z.object({
  name: z.string().max(200).optional(),
  company: z.string().max(200).optional(),
  offer: z.string().max(2000).optional(),
});
const draftSchema = z.object({
  subject: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(30000),
});
export function researchRouter({
  getProfile,
  demoKey = process.env.EMAIL_DEMO_KEY,
  directory,
  researchImpl = research,
} = {}) {
  const router = express.Router(),
    store = new ResearchStore(directory),
    runner = new BatchRunner({
      store,
      research: researchImpl,
      prepare: prepareResearch,
    });
  router.runner = runner;
  router.store = store;
  const brief = (r, sender, review) => {
    const b = researchBrief(r, sender, review);
    const rules = r.prepared.profile.rules;
    const industries = effectiveFacts(r)
      .filter((f) => f.field === "industry")
      .map((f) => f.value.toLowerCase());
    if (
      rules.industry.excluded.some((x) => industries.includes(x.toLowerCase()))
    )
      b.email_status.reasons.push(
        "Company industry is excluded by this research profile.",
      );
    if (prospectStatus(r) === "rejected")
      b.email_status.reasons.push("Company was rejected in review.");
    b.email_status.eligible_for_email = !b.email_status.reasons.length;
    return b;
  };
  router.brief = (id, sender, review) => {
    const r = store.read(id);
    if (r.workflow?.stage === "approved")
      throw new Error("Reopen the approved draft before generating again.");
    return {
      ...brief(
        r,
        sender || r.workflow?.sender || {},
        review || r.workflow?.review || {},
      ),
      record_version: digest(r),
    };
  };
  router.saveGenerated = (id, output, sender, review, version) => {
    const r = store.read(id);
    // Never overwrite a newer review, CSV import or draft with an old AI response.
    if (version && digest(r) !== version) {
      const error = new Error(
        "This company changed during generation. Reload it, review the changes and generate again.",
      );
      error.code = "STALE_RESEARCH";
      throw error;
    }
    if (r.workflow?.stage === "approved")
      throw new Error("Reopen the approved draft first.");
    sender = sender || r.workflow?.sender || {};
    review = review || r.workflow?.review || {};
    const b = brief(r, sender, review);
    if (!b.email_status.eligible_for_email)
      throw new Error(
        "Review changed during generation. Review the company again.",
      );
    r.workflow = {
      ...r.workflow,
      review,
      sender,
      draft: { subject: output.subject, body: output.body },
      draft_requires_review: false,
      draft_notes: [
        ...(output.review_notes || []),
        ...(output.unresolved_fields || []),
      ],
      stage: "draft",
      updated_at: new Date().toISOString(),
    };
    store.write(r);
  };
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!demoKey)
      return res.status(503).json({
        error:
          "Set EMAIL_DEMO_KEY in the server environment to protect your workspace.",
      });
    const a = Buffer.from(req.get("X-Demo-Key") || ""),
      b = Buffer.from(demoKey);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      return res
        .status(401)
        .json({ error: "Enter the correct workspace password." });
    next();
  });
  const previews = new Map();
  const present = (r) => ({ ...r, contacts: contactOptions(r) });
  const summary = (r) => ({
    id: r.id,
    company: r.input.company,
    created_at: r.created_at,
    identity: r.identity,
    profile: r.prepared.profile.name,
    score: r.prepared.fit_score.total,
    template: r.prepared.template.id,
    stage: r.workflow?.stage || "review",
    batch_id: r.batch_id || null,
    prospect_status: prospectStatus(r),
    classification: classifyResearch(r),
    notes: r.workflow?.prospect_notes || "",
    follow_up: r.workflow?.follow_up || "",
  });
  router.post("/records/:id/prospect", (req, res) => {
    try {
      const b = z
        .object({
          status: z.enum(["pending", "saved", "rejected"]),
          notes: z.string().max(5000).default(""),
          follow_up: z
            .string()
            .refine(
              (v) =>
                !v ||
                (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
                  !Number.isNaN(Date.parse(v)) &&
                  new Date(v).toISOString().slice(0, 10) === v),
              "Use a valid date.",
            )
            .default(""),
        })
        .parse(req.body);
      const r = store.read(req.params.id);
      r.workflow = {
        ...r.workflow,
        prospect_status: b.status,
        prospect_notes: b.notes,
        follow_up: b.follow_up,
        prospect_updated_at: new Date().toISOString(),
        ...(b.status === "saved"
          ? {
              prospect_saved_at:
                r.workflow?.prospect_saved_at || new Date().toISOString(),
            }
          : {}),
      };
      // Reconsidering a legacy rejection restores its preserved draft, without approving it.
      if (r.workflow.stage === "rejected" && b.status !== "rejected")
        r.workflow.stage = r.workflow.draft ? "draft" : "review";
      store.write(r);
      res.json(r);
    } catch (e) {
      res.status(400).json({
        error:
          e instanceof z.ZodError
            ? "Check the prospect decision, notes and follow-up date."
            : e.message,
      });
    }
  });
  router.get("/history", (_req, res) =>
    res.json({ records: store.all().map(summary) }),
  );
  router.get("/records/:id", (req, res) => {
    try {
      res.json(present(store.read(req.params.id)));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  router.get("/batches", (_req, res) =>
    res.json({
      batches: store.all(true).map(({ jobs, ...b }) => ({
        ...b,
        total: jobs.length,
        counts: jobs.reduce(
          (a, j) => ((a[j.status] = (a[j.status] || 0) + 1), a),
          {},
        ),
      })),
    }),
  );
  router.get("/batches/:id", (req, res) => {
    try {
      res.json(store.read(req.params.id, true));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });
  router.post("/batches", async (req, res) => {
    try {
      if (researchImpl === research && !process.env.OPENROUTER_API_KEY)
        return res.status(503).json({
          error: "Configure OPENROUTER_API_KEY before starting research.",
        });
      const b = z
        .object({
          name: z.string().trim().max(100).optional(),
          inputs: z.array(inputSchema).min(1).max(500),
          profile_id: z.string().min(1).max(100),
        })
        .parse(req.body);
      if (store.all(true).filter((b) => b.status === "running").length >= 5)
        return res.status(429).json({
          error:
            "Five batches are already active. Pause one or wait for it to finish.",
        });
      const profile = await getProfile(b.profile_id);
      res.status(202).json(runner.create(b.inputs, profile, b.name));
    } catch (e) {
      res.status(400).json({
        error:
          e instanceof z.ZodError
            ? "Check company names and email formats. Batches accept 1–500 companies."
            : e.message,
      });
    }
  });
  router.post("/batches/:id/:action", (req, res) => {
    try {
      res.json(runner.control(req.params.id, req.params.action));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  router.post("/import", (req, res) => {
    try {
      const b = z
        .object({
          csv: z.string().max(800000),
          mapping: z.record(z.string(), z.string().max(200)).optional(),
        })
        .parse(req.body);
      res.json(importCSV(b.csv, b.mapping));
    } catch (e) {
      res.status(400).json({
        error: e instanceof z.ZodError ? "Invalid CSV request." : e.message,
      });
    }
  });
  // These routes are local-only: no search, model or batch runner calls.
  const csvSchema = z.object({
    csv: z.string().max(800000),
    mapping: z.record(z.string(), z.string().max(200)).optional(),
  });
  router.post("/updates/preview", (req, res) => {
    try {
      const b = csvSchema.parse(req.body),
        parsed = importCSV(b.csv, b.mapping);
      const preview = previewUpdates(parsed.companies, store.all());
      for (const [id, p] of previews)
        if (p.expires < Date.now()) previews.delete(id);
      if (previews.size >= 20) previews.delete(previews.keys().next().value);
      const token = randomUUID();
      previews.set(token, { ...preview, expires: Date.now() + 15 * 60 * 1000 });
      res.json({
        token,
        rows: preview.rows,
        counts: preview.counts,
        errors: parsed.errors,
        headers: parsed.headers,
        mapping: parsed.mapping,
      });
    } catch (e) {
      res.status(400).json({
        error: e instanceof z.ZodError ? "Invalid CSV request." : e.message,
      });
    }
  });
  router.post("/updates/confirm", (req, res) => {
    try {
      const { token } = z.object({ token: z.string().uuid() }).parse(req.body),
        p = previews.get(token);
      if (!p || p.expires < Date.now())
        return res.status(409).json({
          error: "Preview expired or already used. Preview the CSV again.",
        });
      for (const r of p.proposed)
        if (digest(store.read(r.id)) !== p.versions[r.id])
          return res.status(409).json({
            error: "A matched record changed. Preview again before importing.",
          });
      store.writeMany(p.proposed);
      previews.delete(token);
      res.json({
        updated: p.proposed.length,
        skipped: p.rows.filter(
          (x) => !["update", "duplicate"].includes(x.status),
        ).length,
      });
    } catch (e) {
      res.status(400).json({
        error: e instanceof z.ZodError ? "Invalid confirmation." : e.message,
      });
    }
  });
  router.post("/records/:id/contacts", (req, res) => {
    try {
      const r = store.read(req.params.id);
      const b = z
        .object({
          action: z.enum(["add", "edit", "remove"]),
          id: z.string().uuid().optional(),
          contact: z.unknown().optional(),
        })
        .parse(req.body);
      if (b.action === "remove") {
        if (!b.id) throw new Error("Choose a manual contact.");
        removeManualContact(r, b.id);
      } else {
        if (b.action === "edit" && !b.id)
          throw new Error("Choose a manual contact.");
        upsertManualContact(
          r,
          b.contact,
          b.action === "edit" ? b.id : undefined,
        );
      }
      r.prepared = prepareResearch(r, r.prepared.profile);
      r.updated_at = new Date().toISOString();
      store.write(r);
      res.json(present(r));
    } catch (e) {
      res.status(400).json({
        error:
          e instanceof z.ZodError
            ? "Enter a full name, job title and valid email; check field lengths."
            : e.message,
      });
    }
  });
  router.post("/records/:id/recover-contacts", (req, res) => {
    try {
      const r = store.read(req.params.id),
        added = recoverEmailFacts(r.sources, r.input, effectiveFacts(r));
      if (added.length) {
        r.supplemental_facts = [...(r.supplemental_facts || []), ...added];
        r.prepared = prepareResearch(r, r.prepared.profile);
        store.write(r);
      }
      res.json({ added: added.length, record: present(r) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  router.post("/records/:id/review", (req, res) => {
    try {
      const b = z
          .object({ review: reviewSchema, sender: senderSchema.optional() })
          .parse(req.body),
        r = store.read(req.params.id);
      if (r.workflow?.stage === "approved")
        return res.status(409).json({
          error: "Reopen the approved draft before changing its review.",
        });
      const changed =
        JSON.stringify(r.workflow?.review) !== JSON.stringify(b.review) ||
        JSON.stringify(r.workflow?.sender) !== JSON.stringify(b.sender || {});
      r.workflow = {
        ...r.workflow,
        ...(changed ? { draft_requires_review: !!r.workflow?.draft } : {}),
        review: b.review,
        sender: b.sender || {},
        stage: "review",
        updated_at: new Date().toISOString(),
      };
      store.write(r);
      res.json({ record: r, brief: brief(r, b.sender, b.review) });
    } catch (e) {
      res.status(400).json({
        error: e instanceof z.ZodError ? "Invalid review details." : e.message,
      });
    }
  });
  router.post("/records/:id/stage", (req, res) => {
    try {
      const { stage } = z
          .object({ stage: z.enum(["review", "rejected", "approved"]) })
          .parse(req.body),
        r = store.read(req.params.id);
      if (stage === "approved") {
        if (r.workflow?.draft_requires_review)
          return res.status(409).json({
            error:
              "Review the preserved draft and save edits after the contact or company update.",
          });
        const b = brief(r, r.workflow?.sender || {}, r.workflow?.review || {});
        if (!b.email_status.eligible_for_email)
          return res
            .status(409)
            .json({ error: b.email_status.reasons.join(" ") });
        const draft = draftSchema.safeParse(r.workflow?.draft);
        if (
          !draft.success ||
          /\[[^\]]+\]|\{\{/.test(draft.data.subject + draft.data.body)
        )
          return res.status(409).json({
            error:
              "Complete the draft and replace placeholders before approval.",
          });
      }
      r.workflow = {
        ...r.workflow,
        ...(stage === "rejected"
          ? { prospect_status: "rejected" }
          : stage === "review" && prospectStatus(r) === "rejected"
            ? { prospect_status: "pending" }
            : {}),
        stage,
        updated_at: new Date().toISOString(),
      };
      store.write(r);
      res.json(r);
    } catch (e) {
      res.status(400).json({
        error: e instanceof z.ZodError ? "Invalid review action." : e.message,
      });
    }
  });
  router.post("/records/:id/draft", (req, res) => {
    try {
      const draft = draftSchema.parse(req.body),
        r = store.read(req.params.id);
      if (prospectStatus(r) === "rejected" || r.workflow?.stage === "approved")
        return res
          .status(409)
          .json({ error: "Reopen this company before editing its draft." });
      r.workflow = {
        ...r.workflow,
        draft,
        draft_requires_review: false,
        stage: "draft",
        updated_at: new Date().toISOString(),
      };
      store.write(r);
      res.json(r);
    } catch (e) {
      res.status(400).json({
        error:
          e instanceof z.ZodError
            ? "Provide a subject and email body."
            : e.message,
      });
    }
  });
  router.get("/export", (req, res) => {
    try {
      let records = store.all();
      if (req.query.prospect_status)
        records = records.filter(
          (r) => prospectStatus(r) === req.query.prospect_status,
        );
      if (req.query.batch_id) {
        store.read(req.query.batch_id, true);
        records = records.filter((r) => r.batch_id === req.query.batch_id);
      }
      if (req.query.id) records = [store.read(req.query.id)];
      if (req.query.format === "csv") {
        res
          .attachment("company-research.csv")
          .type("text/csv")
          .send(csvExport(records));
      } else {
        res
          .attachment("company-research.json")
          .json({ exported_at: new Date().toISOString(), records });
      }
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  router.post("/rescore", async (req, res) => {
    try {
      const { profile_id } = z
          .object({ profile_id: z.string().min(1) })
          .parse(req.body),
        p = await getProfile(profile_id);
      let count = 0;
      for (const r of store.all()) {
        if (
          r.workflow?.stage === "approved" ||
          prospectStatus(r) === "rejected"
        )
          continue;
        r.prepared = prepareResearch(r, p);
        store.write(r);
        count++;
      }
      res.json({ count });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  router.use((err, _req, res, _next) =>
    res.status(500).json({
      error: "Could not read or save workspace data. Check persistent storage.",
    }),
  );
  return router;
}
