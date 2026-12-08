import { parse } from "csv-parse/sync";
import { domain } from "./contacts.js";
const normal = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export const aliases = {
  company: [
    "company name",
    "company",
    "organization name",
    "account name",
    "company name for emails",
  ],
  email: ["email", "email address", "business email"],
  website: ["website", "company website", "company domain", "domain"],
  name: ["full name", "contact name", "contact", "name"],
  first: ["first name"],
  last: ["last name"],
  role: ["title", "job title", "role"],
  phone: [
    "corporate phone",
    "company phone",
    "work direct phone",
    "phone",
    "phones",
  ],
  email_status: ["email status", "primary email status"],
  opt_out: ["email opt out", "unsubscribed", "do not email"],
  do_not_call: ["do not call"],
  industry: ["industry"],
  employees: ["# employees", "employees", "number of employees"],
  location: ["company city", "company address", "location"],
  revenue: ["annual revenue", "revenue"],
  linkedin: ["company linkedin url"],
  technologies: ["technologies"],
  focus: ["keywords", "focus"],
  notes: ["source or notes", "contact notes", "source", "notes"],
};
export function importCSV(csv, mapping = {}) {
  const rows = parse(csv, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: false,
    max_record_size: 50000,
  });
  if (rows.length < 2)
    throw new Error("CSV needs headers and at least one data row.");
  if (rows.length > 501) throw new Error("Import at most 500 rows at a time.");
  const headers = rows.shift().map((s) => s.trim());
  if (new Set(headers.map(normal)).size !== headers.length)
    throw new Error("CSV has duplicate column headers. Rename them first.");
  const resolved = {};
  for (const [field, names] of Object.entries(aliases)) {
    const selected = mapping[field];
    resolved[field] = Object.hasOwn(mapping, field)
      ? selected
        ? headers.indexOf(selected)
        : -1
      : headers.findIndex((h) => names.map(normal).includes(normal(h)));
  }
  if (resolved.company < 0)
    return {
      headers,
      mapping: Object.fromEntries(
        Object.entries(resolved).map(([k, i]) => [k, headers[i] || ""]),
      ),
      companies: [],
      errors: ["Choose the company-name column."],
    };
  const companies = [],
    byKey = new Map(),
    errors = [];
  rows.forEach((row, i) => {
    const fields = Object.fromEntries(
      Object.entries(resolved).map(([k, j]) => [
        k,
        j < 0
          ? ""
          : String(row[j] || "")
              .trim()
              .slice(0, 2000),
      ]),
    );
    if (!fields.company) {
      errors.push(`Row ${i + 2}: company name missing; skipped.`);
      return;
    }
    if (fields.company.length > 200) {
      errors.push(`Row ${i + 2}: company name too long; skipped.`);
      return;
    }
    fields.name =
      fields.name || [fields.first, fields.last].filter(Boolean).join(" ");
    // Keep equal names with different supplied domains separate; do not merge unrelated companies.
    const key = normal(fields.company) + "|" + domain(fields.website);
    if (!byKey.has(key)) {
      const c = {
        company: fields.company,
        email: fields.email,
        website: fields.website,
        imported: [],
      };
      byKey.set(key, c);
      companies.push(c);
    }
    byKey.get(key).imported.push(fields);
  });
  return {
    headers,
    mapping: Object.fromEntries(
      Object.entries(resolved).map(([k, i]) => [k, headers[i] || ""]),
    ),
    companies,
    errors,
  };
}
