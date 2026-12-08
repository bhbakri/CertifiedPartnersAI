// CSV updates are additive and previewed. Match existing identities conservatively; never create a company or invoke paid research from this module.
import { createHash, randomUUID } from "node:crypto";
import {
  domain,
  normalizeName,
  contactOptions,
  validEmail,
  effectiveFacts,
} from "./contacts.js";
import { prepareResearch } from "./engine.js";
export const digest = (r) =>
  createHash("sha256").update(JSON.stringify(r)).digest("hex");
const companyFields = [
  "website",
  "industry",
  "employees",
  "revenue",
  "location",
  "technologies",
  "focus",
  "linkedin",
  "phone",
];
const normal = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
function recordDomains(r) {
  return new Set(
    [
      domain(r.input.website),
      ...effectiveFacts(r)
        .filter((f) => f.field === "website")
        .map((f) => domain(f.value)),
    ].filter(Boolean),
  );
}
function candidates(input, records) {
  const name = normalizeName(input.company),
    host = domain(input.website);
  const byName = records.filter((r) => normalizeName(r.input.company) === name);
  if (!host) return { matches: byName };
  const byDomain = records.filter((r) => recordDomains(r).has(host));
  const exact = byName.filter((r) => recordDomains(r).has(host));
  if (exact.length) return { matches: exact };
  // A name pointing at one record and a domain pointing elsewhere needs human resolution.
  if (byName.length && byDomain.length)
    return {
      matches: [
        ...new Map([...byName, ...byDomain].map((r) => [r.id, r])).values(),
      ],
      conflict: true,
    };
  if (byDomain.length) return { matches: byDomain };
  const noDomain = byName.filter((r) => !recordDomains(r).size);
  if (noDomain.length) return { matches: noDomain };
  if (byName.length) return { matches: byName, conflict: true };
  return { matches: [] };
}
export function supplement(record, input) {
  const r = structuredClone(record),
    added = [],
    conflicts = [];
  r.input.imported = [...(r.input.imported || [])];
  r.supplemental_facts = [...(r.supplemental_facts || [])];
  const sourceId = "CSV-" + randomUUID();
  for (const raw of input.imported || []) {
    const row = Object.fromEntries(
      Object.entries(raw)
        .filter(([, v]) => String(v || "").trim())
        .map(([k, v]) => [k, String(v).trim()]),
    );
    if (row.email && !validEmail(row.email))
      throw new Error("Invalid email address: " + row.email);
    if (row.email) row.email = row.email.toLowerCase();
    // Keep contact fields together. Deduplicate identical rows and already-known contact values.
    const old = [...(r.input.imported || [])]
      .reverse()
      .find(
        (x) =>
          normal(x.email) === normal(row.email) &&
          normalizeName(x.name) === normalizeName(row.name),
      );
    const known = contactOptions(r).find(
      (c) =>
        normal(c.email) === normal(row.email) &&
        normalizeName(c.name) === normalizeName(row.name),
    );
    const sameContactRow = r.input.imported.some((x) =>
      ["name", "role", "email", "phone", "notes"].every(
        (k) => !row[k] || normal(x[k]) === normal(row[k]),
      ),
    );
    const contactChanged =
      !sameContactRow &&
      ["name", "role", "email", "phone", "notes"].some(
        (k) =>
          row[k] &&
          !(
            (old && normal(old[k]) === normal(row[k])) ||
            (known && normal(known[k]) === normal(row[k]))
          ),
      );
    const suppressionChanged = ["opt_out", "do_not_call"].some(
      (k) => row[k] && normal(row[k]) !== normal(old?.[k]),
    );
    let rowAdded = false;
    for (const field of companyFields) {
      const value = row[field];
      if (!value || (field === "phone" && row.name)) continue;
      const existing = effectiveFacts(r).filter((f) => f.field === field);
      if (
        existing.some((f) => normal(f.value) === normal(value)) ||
        normal([...new Set(existing.map((f) => f.value))].join("; ")) ===
          normal(value)
      )
        continue;
      if (existing.length)
        conflicts.push(field + ": additional CSV value retained for review");
      r.supplemental_facts.push({
        field,
        value,
        source: sourceId,
        quote: JSON.stringify(row),
        person: "",
        origin: "csv",
      });
      added.push(field);
      rowAdded = true;
    }
    if (contactChanged || suppressionChanged || rowAdded) {
      // Preserve previous rows and their provenance; blank values never replace data.
      if (!r.input.imported.some((x) => digest(x) === digest(row)))
        r.input.imported.push(row);
      if (contactChanged) added.push("contact");
      if (suppressionChanged) added.push("suppression");
    }
  }
  if (!added.length) return { record, added, conflicts };
  r.sources = [
    ...r.sources,
    {
      id: sourceId,
      url: null,
      title: "CSV supplement — user supplied, not independently verified",
      text: JSON.stringify(input.imported),
      retrieved_at: new Date().toISOString(),
    },
  ];
  r.prepared = prepareResearch(r, record.prepared.profile);
  r.updated_at = new Date().toISOString();
  r.workflow = { ...r.workflow, draft_requires_review: !!r.workflow?.draft };
  if (r.workflow.stage === "approved") r.workflow.stage = "draft";
  // No new contact or CSV status can grant verification; preserve existing explicit checks.
  r.update_history = [
    ...(r.update_history || []),
    { at: r.updated_at, type: "csv_supplement", fields: [...new Set(added)] },
  ];
  return { record: r, added, conflicts };
}
export function previewUpdates(inputs, records) {
  const proposed = new Map(),
    versions = new Map(),
    rows = [];
  for (const input of inputs) {
    const { matches, conflict } = candidates(input, records);
    if (!matches.length) {
      rows.push({
        company: input.company,
        website: input.website,
        status: "unmatched",
        message: "No existing company matched. No record will be created.",
        candidates: [],
      });
      continue;
    }
    if (conflict || matches.length !== 1) {
      rows.push({
        company: input.company,
        website: input.website,
        status: "ambiguous",
        message:
          "Conflicting identity or multiple saved research records. Review manually.",
        candidates: matches.map((r) => ({
          id: r.id,
          company: r.input.company,
        })),
      });
      continue;
    }
    const original = matches[0],
      base = proposed.get(original.id) || original;
    try {
      const result = supplement(base, input);
      if (result.added.length) {
        proposed.set(original.id, result.record);
        versions.set(original.id, digest(original));
      }
      rows.push({
        company: input.company,
        website: input.website,
        record_id: original.id,
        status: result.added.length ? "update" : "duplicate",
        incoming: input.imported,
        added: [...new Set(result.added)],
        conflicts: result.conflicts,
        message: result.added.length
          ? "Matched; proposed additions ready."
          : "Matched; no new supported values.",
        candidates: [],
      });
    } catch (e) {
      rows.push({
        company: input.company,
        status: "invalid",
        record_id: original.id,
        message: e.message,
        candidates: [],
      });
    }
  }
  const count = (status) => rows.filter((r) => r.status === status).length;
  return {
    rows,
    counts: {
      matched: count("update") + count("duplicate"),
      updated: proposed.size,
      duplicate: count("duplicate"),
      unmatched: count("unmatched"),
      ambiguous: count("ambiguous"),
      invalid: count("invalid"),
    },
    proposed: [...proposed.values()],
    versions: Object.fromEntries(versions),
  };
}
