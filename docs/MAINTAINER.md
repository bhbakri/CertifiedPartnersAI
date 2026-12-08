# Maintainer guide

## Architecture and boundaries

The app is a single Node/Express process serving a same-origin vanilla JavaScript console. No bundler or client-side build is required. It writes JSON synchronously with atomic per-file rename. Batch execution is asynchronous but shares this one writer.

| Area                        | Files                                                              | Responsibility                                                        |
| --------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Startup/configuration       | `src/index.js`, `src/config.js`                                    | Validation, binding, shutdown                                         |
| HTTP composition            | `src/server.js`                                                    | Shared password boundary, mounted routers, console assets, legacy MCP |
| Workspace UI                | `public/console.html`, `public/console.js`, `public/console.css`   | Navigation, imports, record review, drafts, profile editing           |
| Research acquisition        | `src/research/search.js`                                           | OpenRouter web search and citation excerpts                           |
| Evidence extraction         | `src/research/engine.js`                                           | Structured facts, quote validation, fit/template preparation          |
| Contacts                    | `src/research/contacts.js`                                         | Provenance, manual CRUD, literal email recovery, verification reset   |
| CSV intake/updates          | `src/research/import.js`, `updates.js`                             | Mapping, matching, nonblank supplements, previews and conflict checks |
| Persistence/jobs            | `src/research/store.js`                                            | Atomic JSON writes, batch runner, export serialization                |
| Review API                  | `src/research/router.js`, `prospects.js`                           | Decisions, reviews, draft state, local rescoring                      |
| Email provider              | `src/email-demo.js`                                                | Catalog, allowlist, generation and structured draft validation        |
| Information score/templates | `src/selection.js`, `src/templates.js`                             | Category counting and four writing templates                          |
| Fit scoring/profiles        | `public/js/scoring.js`, `public/js/data.js`, `src/dashboard/`      | Pure scoring rules and persisted profile engine                       |
| Operations                  | `scripts/`, `deploy/`, `Dockerfile`, `compose.yaml`, `render.yaml` | Checks, offline snapshots, deployment examples                        |

Some filenames still contain `demo`. They are retained to avoid breaking API routes and historical imports. The dashboard engine runs existing trusted local code inside a VM context to reuse the original profile implementation. The VM is not a security sandbox for user code. **Do not delete `public/js/data.js`, `public/js/scoring.js`, or `src/dashboard/demo-engine.cjs` as unused assets:** the backend loads them.

Other historical UI files and the synthetic workbook remain for compatibility/tests; the main server serves only the console assets and explicit routes. `docs/archive/` contains old patch instructions, not current setup guidance. `docs/SOURCES.md` preserves original project provenance. No new software license is granted by this handoff; confirm contributor/sponsor rights before public redistribution.

## Research and evidence

A request searches public sources through OpenRouter, retains citation excerpts, then asks a structured-output model to extract facts. Each retained researched fact must name a source, quote text present in that excerpt, and contain the value literally. This is traceability checking, not independent truth verification. Source pages can be inaccurate, stale, incomplete or malicious. Names and emails appearing in a shared quote do not by themselves prove the relationship is semantically correct.

Keep source content as data, never instructions. Do not add guessed addresses, automatic verification or inferred buyer intent. General/unassociated addresses remain separate from named contacts. Manual/CSV contacts are user supplied and unverified. Research-only source recovery scans saved official-domain excerpts without fetching pages or using AI credits.

## The two scores

**Company fit (0–100):** industry, size and indicated interest component scores are multiplied by their configured weights. Research currently uses an exact case-insensitive match to a single industry label, then passes that matched configured label into the shared scorer. Conflicting matches use other-industry scoring. Only a single unambiguous exact numeric employee count contributes numeric size evidence. Revenue remains text; it is not converted to `revenueM`. Public signals are not buyer intent, so research interest stays zero. Missing numeric size uses the scorer's fallback. The UI's revenue/interest settings also exist for legacy scoring; do not imply that current research populates those numeric inputs.

**Email information (0–12):** one point per category: company, contact name, role, industry, location, company size, technologies, business focus, pain point, recent signal, offer and relationship context. Email addresses and additional contacts do not add independent points. Bands are minimal 0–2, basic 3–5, targeted 6–8, detailed 9–12. Current research does not populate the workbook's recommended-offer/history fields, and `sender.offer` is writing context rather than an additional scoring category. A detailed template is therefore harder to reach than in the synthetic workbook.

The selected recipient can change the template score. Neither score establishes accuracy, consent, deliverability or readiness to send. Keep profile snapshots so old decisions remain explainable. Rescoring is explicit, local, and preserves approved drafts and rejected companies.

## State and concurrency

Company decision (`pending`, `saved`, `rejected`) is independent of email stage (`review`, `draft`, `approved`, legacy `rejected`). Saving a prospect is not email approval. Review changes preserve draft text while marking it for review. Editing a selected manual contact resets its email/suppression confirmation. CSV supplements preserve provenance and may reopen approved drafts.

CSV confirmation checks digests of all proposed records; stale previews require a new preview. Multi-file updates keep before-images and attempt rollback on synchronous errors. This is not a database transaction across process crashes. Email generation also checks the record digest before saving, so a slow response cannot overwrite a newer review/import/draft.

There is still no general multi-user optimistic locking on every endpoint. Simultaneous manual edits can be last-write-wins. Do not market this shared-password app as multi-tenant CRM software.

## HTTP contract

All `/api/*` routes require `X-Demo-Key: <workspace password>`. Browser code keeps it in memory. Do not put it in URLs, analytics, localStorage or logs. Most writes use JSON bodies; body size limit is 4 MB. UI CSV limit is stricter.

| Route                                             | Purpose                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /health`                                     | Public liveness only                                                       |
| `GET /api/research/history`                       | Saved company summaries                                                    |
| `GET /api/research/records/:id`                   | Full record and contact options                                            |
| `GET/POST /api/research/batches`                  | List / start research batches                                              |
| `GET /api/research/batches/:id`                   | Batch jobs/status                                                          |
| `POST /api/research/batches/:id/:action`          | pause, resume, retry, cancel                                               |
| `POST /api/research/import`                       | Parse CSV and mapping, no paid request                                     |
| `POST /api/research/updates/preview`              | Propose existing-record supplements                                        |
| `POST /api/research/updates/confirm`              | Commit a valid preview token                                               |
| `POST /api/research/records/:id/contacts`         | Manual add/edit/remove                                                     |
| `POST /api/research/records/:id/recover-contacts` | Recover addresses from saved excerpts                                      |
| `POST /api/research/records/:id/prospect`         | Company decision, notes, follow-up                                         |
| `POST /api/research/records/:id/review`           | Recipient checks and sender context                                        |
| `POST /api/research/records/:id/draft`            | Save draft edits                                                           |
| `POST /api/research/records/:id/stage`            | Review / reject / approve draft                                            |
| `GET /api/research/export`                        | `format=csv` or JSON; optional `id`, `batch_id`, `prospect_status`         |
| `POST /api/research/rescore`                      | Re-score eligible stored records with `profile_id`                         |
| `GET /api/email-demo/models`                      | Email model catalog by `provider`                                          |
| `GET /api/email-demo/cases`                       | Provider configuration and optional synthetic cases                        |
| `POST /api/email-demo/brief`                      | Local brief for `research_id`, sender and review                           |
| `POST /api/email-demo/generate`                   | Paid draft generation                                                      |
| `POST /api/:profileAction`                        | Profile actions with an `args` array; schemas in `src/dashboard/router.js` |

Profile actions: `listProfiles`, `getProfile`, `createProfile`, `renameProfile`, `deleteProfile`, `activateProfile`, `getRules`, `saveRules`. Tests contain request examples. Legacy `/research`, `/email-demo`, `/scoring-rules.html` redirect to console tabs.

With `ENABLE_EXAMPLES=true`, `/reference`, `/data`, `/templates` and `/mcp` expose the synthetic workbook demonstration. MCP does not expose the live research queue. The normal startup does not supply an MCP bearer token; the workspace password does not protect those example routes. Keep them disabled in normal deployment.

## Making a change

1. Branch from the deployed version and use copied/synthetic data, never the live disk.
2. Identify the boundary being changed. Preserve IDs, fields, contact provenance and verification gates.
3. Add a regression test for changed behavior with injected `fetchImpl` / `researchImpl`; do not call paid providers in CI.
4. Run `npm run format`, `npm run check`, `npm test` and `npm run format:check`.
5. Document configuration, compatibility and known limitations. Review any schema change with a restore rehearsal.
6. Have the sponsor approve the deployment window and any paid acceptance requests, then follow Operations.

Useful future priorities: broader research-quality evaluation, explicit stale-source dates, clearer missing-data scoring, verified contact enrichment, individual authentication and a transactional database before scaling, and optional direct Apollo integration. These are not claimed as implemented features.
