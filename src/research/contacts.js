import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
export const normalizeName = (s) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export function domain(value) {
  try {
    const u = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}
export const validEmail = (s) =>
  z.string().email().max(320).safeParse(s).success;
export const contactSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    role: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320),
    phone: z.string().trim().max(100).default(""),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();
export const effectiveFacts = (r) => [
  ...(r.facts || []),
  ...(r.supplemental_facts || []),
];
const normEmail = (s) =>
  String(s || "")
    .trim()
    .toLowerCase();
export function contactOptions(r) {
  const rows = [];
  const add = (c) => {
    const name = String(c.name || "").trim(),
      email = normEmail(c.email);
    if (!name && !validEmail(email)) return;
    const key = normalizeName(name) + "|" + email;
    const prev = rows.find((x) => x.key === key);
    if (prev) {
      for (const k of ["role", "phone", "notes"])
        if (!prev[k] && c[k]) prev[k] = c[k];
      prev.origins = [...new Set([...prev.origins, c.origin])];
      return;
    }
    rows.push({
      id: c.id || createHash("sha256").update(key).digest("hex").slice(0, 20),
      key,
      name,
      role: c.role || "",
      email: validEmail(email) ? email : "",
      phone: c.phone || "",
      notes: c.notes || "",
      kind: name ? "individual" : "general",
      origin: c.origin,
      origins: [c.origin],
      verified: false,
    });
  };
  const facts = effectiveFacts(r);
  const names = [
    ...new Set(
      facts
        .filter((f) => f.field === "contact_name")
        .map((f) => f.value)
        .concat(facts.filter((f) => f.person).map((f) => f.person)),
    ),
  ];
  for (const name of names) {
    const linked = facts.filter((f) => f.person === name),
      emails = linked.filter((f) => f.field === "email");
    for (const email of emails.length ? emails : [{ value: "" }])
      add({
        name,
        email: email.value,
        role: linked
          .filter((f) => f.field === "role")
          .map((f) => f.value)
          .join("; "),
        phone: linked
          .filter((f) => f.field === "phone")
          .map((f) => f.value)
          .join("; "),
        origin: "research",
      });
  }
  for (const f of facts.filter((f) => f.field === "email" && !f.person))
    add({
      email: f.value,
      phone: facts
        .filter((x) => x.field === "phone" && !x.person)
        .map((x) => x.value)
        .join("; "),
      origin: f.origin || "research",
    });
  const imports = r.input.imported || [];
  for (const c of imports)
    add({
      ...c,
      name: c.name || [c.first, c.last].filter(Boolean).join(" "),
      origin: "csv",
    });
  if (
    r.input.email &&
    !imports.some((c) => normEmail(c.email) === normEmail(r.input.email))
  )
    add({ email: r.input.email, origin: "input" });
  for (const c of r.manual_contacts || []) add({ ...c, origin: "manual" });
  return rows.map(({ key, ...c }) => c);
}
// Recover literal public addresses from the supplied official-company excerpts only.
// Never infer a person's identity from an address or join unrelated names and emails.
export function recoverEmailFacts(sources, input, existing = []) {
  const domains = new Set(
    [
      domain(input.website),
      ...existing
        .filter((f) => f.field === "website")
        .map((f) => domain(f.value)),
    ].filter(Boolean),
  );
  const found = [];
  for (const s of sources) {
    if (!s.url || !domains.size) continue;
    const host = domain(s.url);
    if (![...domains].some((d) => host === d || host.endsWith("." + d)))
      continue;
    const text = String(s.text || "");
    for (const match of text.matchAll(
      /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}/gi,
    )) {
      const email = match[0].replace(/\.+$/, "");
      if (
        !validEmail(email) ||
        [...existing, ...found].some(
          (f) => f.field === "email" && normEmail(f.value) === normEmail(email),
        )
      )
        continue;
      const emailDomain = email.split("@")[1].toLowerCase();
      if (
        ![...domains].some(
          (d) => emailDomain === d || emailDomain.endsWith("." + d),
        )
      )
        continue;
      const quote = text.slice(
        Math.max(0, match.index - 120),
        Math.min(text.length, match.index + email.length + 120),
      );
      // A literal address is recoverable, but its person association still requires review.
      found.push({
        field: "email",
        value: email,
        source: s.id,
        quote,
        person: "",
        origin: "source_extraction",
      });
    }
  }
  return found;
}
export function invalidateContactReview(r, oldContact) {
  const rv = r.workflow?.review;
  if (rv && oldContact && normEmail(rv.email) === normEmail(oldContact.email)) {
    r.workflow.review = { ...rv, email_verified: false, no_opt_out: false };
    r.workflow.draft_requires_review = !!r.workflow.draft;
    if (r.workflow.stage === "approved") r.workflow.stage = "draft";
  }
}
export function upsertManualContact(r, data, id) {
  const c = contactSchema.parse(data);
  c.email = normEmail(c.email);
  const list = r.manual_contacts || [];
  const old = id ? list.find((x) => x.id === id) : null;
  if (id && !old) throw new Error("Manual contact not found.");
  if (
    list.some(
      (x) =>
        x.id !== id &&
        normEmail(x.email) === c.email &&
        normalizeName(x.name) === normalizeName(c.name),
    )
  )
    throw new Error("This manual contact already exists.");
  if (list.length >= 200 && !old)
    throw new Error("Maximum 200 manual contacts per company.");
  if (old) invalidateContactReview(r, old);
  const contact = {
    ...c,
    id: old?.id || randomUUID(),
    origin: "manual",
    verified: false,
    created_at: old?.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  r.manual_contacts = old
    ? list.map((x) => (x.id === id ? contact : x))
    : [...list, contact];
  return contact;
}
export function removeManualContact(r, id) {
  const old = r.manual_contacts?.find((c) => c.id === id);
  if (!old) throw new Error("Manual contact not found.");
  invalidateContactReview(r, old);
  r.manual_contacts = r.manual_contacts.filter((c) => c.id !== id);
}
