# Change log

## Handoff preparation — 2026-12-07

Based on upstream commit `fe41dd86a302719f70793e69d765a5b3db99118b` (Pre Presentation Update).

- Replaced patch-oriented README with current setup and sponsor deployment instructions.
- Added Render persistent-service Blueprint, non-root Docker image/Compose volume, Linux systemd and HTTPS proxy examples.
- Added configuration validation, syntax checking, CI and maintained-code formatting.
- Refreshed vulnerable dependency locks and migrated request validation to patched Zod 4 with explicit record-key schemas.
- Removed brittle source-text rewriting from the profile engine; storage errors now propagate directly instead of being swallowed.
- Added offline JSON snapshot/restore tooling with manifest checksums, path validation and refusal to overwrite existing storage.
- Improved shutdown: stop new jobs, persist paused batches and drain in-flight work within the deadline.
- Prevented stale generated drafts from overwriting newer company/review/import changes.
- Added safe JSON upload-error responses and basic anti-framing/MIME-sniffing response headers.
- Replaced host-specific wording in active API errors; archived obsolete patch instructions and retained compatibility links.
- Added architecture, workflow, scoring limitations, operations, troubleshooting and sponsor handoff documentation.

Existing data paths, template bands, fit scoring rules, manual contacts, CSV supplements and human review requirements are preserved. No live records were read, migrated or deleted. No live deployment or paid AI request was performed during preparation.
