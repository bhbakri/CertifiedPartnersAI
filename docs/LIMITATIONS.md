# Known limitations and deployment boundaries

This is a functional small-team research and drafting workspace. The following boundaries remain explicit so a new maintainer can make informed decisions.

| Area                 | Current limitation                                                                              | Next action                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Access               | One shared password; no individual accounts, roles, audit identity or built-in login throttling | Restrict access at the host/proxy; add proper identity controls before wider use    |
| Storage              | Local JSON, one writer; full lists read from disk                                               | Use durable storage and backups; migrate to a transactional database before scaling |
| CSV transactions     | Before-image recovery and synchronous rollback; no crash-atomic multi-record transaction        | Keep backups; assess database migration for concurrent workloads                    |
| Research quality     | Literal excerpt validation does not prove correctness, freshness or person/email association    | Human source review and a representative quality evaluation                         |
| Numeric fit evidence | Exact employee counts only; revenue text not scored numerically; public news not buying intent  | Improve evidence parsing with tests before changing score claims                    |
| Template information | Research does not populate all legacy offer/history categories                                  | Review category design with sponsor; do not inflate scores to imply richer evidence |
| Repeated companies   | Cross-batch records may repeat; existing-record update flags ambiguous matches                  | Resolve duplicate research records intentionally; no automatic destructive merge    |
| Imports              | Update mode supplements existing companies only; no UI JSON restore                             | Use operational snapshots for migration, new research for absent companies          |
| Contact verification | Public/manual/CSV emails are unverified; no deliverability service                              | Perform independent verification and suppression checks                             |
| Scheduling           | Follow-up dates are labels; batch work requires a running process                               | Add a scheduler/worker only when required                                           |
| Concurrency          | Some ordinary edits remain last-write-wins                                                      | Coordinate users; introduce revisions across all writes if needed                   |
| Provider usage       | Bounded calls/concurrency do not guarantee a fixed bill; failed calls may cost money            | Provider budgets, allowlists and monitored acceptance tests                         |
| External integration | No direct Apollo sync, sending service, CRM writeback or campaign analytics                     | Scope and test each integration separately                                          |
| Examples/MCP         | Synthetic workbook tools, hidden by default; no live queue MCP adapter                          | Keep disabled unless intentionally demonstrating public sample data                 |
| Handoff validation   | Mocked automated tests; no paid provider or live Render deployment in this release preparation  | Sponsor completes deployment/restore/live acceptance checklist                      |

Do not represent historical sample runs, projected savings or template-rule agreement as measured live research accuracy. Record the model, profile, date, sample size and actual provider usage when evaluating the deployed system.
