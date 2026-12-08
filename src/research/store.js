// Single-writer JSON persistence and bounded batch execution. Do not share this directory across multiple processes; see docs/OPERATIONS.md.
import { contactOptions, effectiveFacts } from "./contacts.js";
import { prospectStatus, classifyResearch } from "./prospects.js";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
export class ResearchStore {
  constructor(
    directory = process.env.RESEARCH_DATA_DIR || resolve(".runtime/research"),
  ) {
    this.directory = directory;
    this.batchDir = join(directory, "batches");
    mkdirSync(this.batchDir, { recursive: true });
  }
  path(id, batch = false) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Record not found.");
    return join(batch ? this.batchDir : this.directory, id + ".json");
  }
  write(value, batch = false) {
    const path = this.path(value.id, batch);
    writeFileSync(path + ".tmp", JSON.stringify(value), { mode: 0o600 });
    renameSync(path + ".tmp", path);
    return value;
  }
  writeMany(records) {
    // Keep before-images for recovery; validate/stage every file before changing records.
    if (!records.length) return;
    const backupDir = join(this.directory, "update-backups", randomUUID());
    mkdirSync(backupDir, { recursive: true });
    const originals = records.map((r) => ({
      id: r.id,
      bytes: readFileSync(this.path(r.id), "utf8"),
    }));
    for (const old of originals)
      writeFileSync(join(backupDir, old.id + ".json"), old.bytes, {
        mode: 0o600,
      });
    const staged = [];
    try {
      for (const r of records) {
        const path = this.path(r.id) + ".update";
        writeFileSync(path, JSON.stringify(r), { mode: 0o600 });
        staged.push(path);
      }
      for (let i = 0; i < records.length; i++)
        renameSync(staged[i], this.path(records[i].id));
    } catch (e) {
      for (const old of originals) {
        const path = this.path(old.id);
        writeFileSync(path + ".restore", old.bytes, { mode: 0o600 });
        renameSync(path + ".restore", path);
      }
      throw e;
    } finally {
      for (const path of staged) if (existsSync(path)) unlinkSync(path);
    }
  }
  read(id, batch = false) {
    try {
      return JSON.parse(readFileSync(this.path(id, batch), "utf8"));
    } catch {
      throw new Error("Record not found.");
    }
  }
  has(id) {
    return existsSync(this.path(id));
  }
  all(batch = false) {
    return readdirSync(batch ? this.batchDir : this.directory)
      .filter((f) => /^[a-f0-9-]{36}\.json$/.test(f))
      .map((f) => this.read(f.slice(0, -5), batch))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }
}
export function deduplicateInputs(inputs) {
  const map = new Map();
  for (const raw of inputs) {
    const input = { ...raw, company: raw.company.trim() };
    const key =
      input.company.toLowerCase().replace(/\s+/g, " ") +
      "|" +
      (input.website || "").trim().toLowerCase().replace(/\/$/, "");
    if (!map.has(key)) {
      map.set(key, { ...input, imported: [...(input.imported || [])] });
      continue;
    }
    const existing = map.get(key);
    existing.imported.push(...(input.imported || []));
    if (input.email && input.email !== existing.email)
      existing.imported.push({ company: input.company, email: input.email });
  }
  return [...map.values()];
}
export class BatchRunner {
  constructor({ store, research, prepare, concurrency = 2 }) {
    Object.assign(this, { store, research, prepare, concurrency });
    this.active = 0;
    this.closed = false;
    this.waiters = [];
    this.drainWaiters = [];
    this.timer = null;
    // A stopped process never silently restarts paid work. Recover completed writes, then require Resume.
    for (const batch of store.all(true)) {
      let changed = false;
      for (const job of batch.jobs) {
        if (job.status === "running") {
          job.status = store.has(job.id) ? "succeeded" : "pending";
          job.error =
            job.status === "pending"
              ? "Interrupted; review and resume to retry."
              : null;
          changed = true;
        }
      }
      if (batch.status === "running") {
        batch.status = "paused";
        changed = true;
      }
      if (changed) store.write(batch, true);
    }
  }
  create(inputs, profile, name) {
    const batch = {
      id: randomUUID(),
      name: name || "Company research",
      created_at: new Date().toISOString(),
      status: "running",
      profile,
      jobs: deduplicateInputs(inputs).map((input) => ({
        id: randomUUID(),
        input,
        status: "pending",
        attempts: 0,
        error: null,
      })),
    };
    this.store.write(batch, true);
    this.kick();
    return batch;
  }
  control(id, action) {
    const b = this.store.read(id, true);
    if (action === "pause") {
      b.status = "paused";
    } else if (action === "resume") {
      if (b.status === "cancelled")
        throw new Error("Cancelled batches cannot resume.");
      b.status = "running";
    } else if (action === "retry") {
      if (b.status === "cancelled")
        throw new Error("Cancelled batches cannot retry.");
      b.jobs.forEach((j) => {
        if (j.status === "failed") {
          j.status = "pending";
          j.error = null;
        }
      });
      b.status = "running";
    } else if (action === "cancel") {
      b.status = "cancelled";
      b.jobs.forEach((j) => {
        if (j.status === "pending") j.status = "cancelled";
      });
    } else throw new Error("Invalid batch action.");
    this.store.write(b, true);
    this.kick();
    return b;
  }
  kick() {
    if (this.closed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, 0);
  }
  pump() {
    if (this.closed) return;
    while (this.active < this.concurrency) {
      const batch = this.store
        .all(true)
        .reverse()
        .find(
          (b) =>
            b.status === "running" &&
            b.jobs.some((j) => j.status === "pending"),
        );
      if (!batch) break;
      const job = batch.jobs.find((j) => j.status === "pending");
      job.status = "running";
      job.attempts++;
      job.started_at = new Date().toISOString();
      this.store.write(batch, true);
      this.active++;
      void this.execute(batch.id, job.id);
    }
    for (const b of this.store.all(true)) {
      if (
        b.status === "running" &&
        !b.jobs.some((j) => ["pending", "running"].includes(j.status))
      ) {
        b.status = "completed";
        b.completed_at = new Date().toISOString();
        this.store.write(b, true);
      }
    }
    if (!this.active) this.waiters.splice(0).forEach((r) => r());
  }
  async execute(batchId, jobId) {
    try {
      const b = this.store.read(batchId, true),
        job = b.jobs.find((j) => j.id === jobId);
      if (!this.store.has(jobId)) {
        const record = await this.research(job.input);
        record.id = jobId;
        record.batch_id = batchId;
        record.prepared = this.prepare(record, b.profile);
        record.workflow = {
          stage: "review",
          updated_at: new Date().toISOString(),
        };
        this.store.write(record);
      }
      const latest = this.store.read(batchId, true),
        j = latest.jobs.find((j) => j.id === jobId);
      j.status = "succeeded";
      j.error = null;
      j.finished_at = new Date().toISOString();
      this.store.write(latest, true);
    } catch (e) {
      const latest = this.store.read(batchId, true),
        j = latest.jobs.find((j) => j.id === jobId);
      j.status = "failed";
      j.error =
        /^(Configure|Search service|No web|Research AI|OpenRouter)/.test(
          e.message,
        )
          ? e.message
          : "Research interrupted or could not be saved. Retry this item.";
      this.store.write(latest, true);
    } finally {
      this.active--;
      this.kick();
      if (this.closed && !this.active) {
        this.drainWaiters.splice(0).forEach((resolve) => resolve());
        this.waiters.splice(0).forEach((resolve) => resolve());
      }
    }
  }
  async idle() {
    if (
      this.timer ||
      this.active ||
      this.store
        .all(true)
        .some(
          (b) =>
            b.status === "running" &&
            b.jobs.some((j) => j.status === "pending"),
        )
    )
      await new Promise((r) => this.waiters.push(r));
  }
  // Stop scheduling, persist paused status, and drain in-flight work.
  async shutdown() {
    this.close();
    for (const batch of this.store.all(true)) {
      if (batch.status === "running") {
        batch.status = "paused";
        this.store.write(batch, true);
      }
    }
    if (this.active)
      await new Promise((resolve) => this.drainWaiters.push(resolve));
  }
  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
export function csvExport(records) {
  const quote = (value) =>
    '"' +
    String(value ?? "")
      .replace(/^(?:\s*[=+@\-]|[\t\r\n])/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const rows = [
    [
      "Company",
      "Website",
      "Status",
      "Identity",
      "Profile",
      "Fit score",
      "Template",
      "Email",
      "Contact",
      "Job Title",
      "Phone",
      "Contact origin",
      "Contact notes",
      "Industry",
      "Location",
      "Employees",
      "Revenue",
      "Technologies",
      "Focus",
      "Sources",
      "Research ID",
      "Draft subject",
      "Draft body",
      "Prospect status",
      "Fit group",
      "Prospect notes",
      "Follow-up date",
      "Draft requires review",
      "Manual contacts JSON",
    ],
  ];
  for (const r of records) {
    const values = (f) =>
      [
        ...new Set(
          effectiveFacts(r)
            .filter((x) => x.field === f)
            .map((x) => x.value),
        ),
      ].join("; ");
    const contacts = contactOptions(r);
    // One row per contact preserves name/email relationships and supports CSV re-import.
    for (const c of contacts.length ? contacts : [{}])
      rows.push([
        r.input.company,
        r.input.website || values("website"),
        r.workflow?.stage || "review",
        r.identity,
        r.prepared.profile.name,
        r.prepared.fit_score.total,
        r.prepared.template.id,
        c.email || "",
        c.name || "",
        c.role || "",
        c.phone || values("phone"),
        (c.origins || []).join("; "),
        c.notes || "",
        values("industry"),
        values("location"),
        values("employees"),
        values("revenue"),
        values("technologies"),
        values("focus"),
        r.sources
          .map((s) => s.url)
          .filter(Boolean)
          .join("; "),
        r.id,
        r.workflow?.draft?.subject || "",
        r.workflow?.draft?.body || "",
        prospectStatus(r),
        classifyResearch(r).group,
        r.workflow?.prospect_notes || "",
        r.workflow?.follow_up || "",
        r.workflow?.draft_requires_review ? "yes" : "no",
        JSON.stringify(r.manual_contacts || []),
      ]);
  }
  return "\uFEFF" + rows.map((row) => row.map(quote).join(",")).join("\r\n");
}
