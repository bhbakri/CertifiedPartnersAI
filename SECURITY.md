# Security and private data

Report suspected vulnerabilities privately to the sponsor's designated deployment owner. Do not post keys, passwords, contact exports or complete research excerpts in public issues. There is no student-operated ongoing security support commitment.

This release uses a shared workspace password and is intended for a small trusted team. Use HTTPS, restrict access where appropriate, configure provider budgets, and retain private off-host backups. It does not offer user accounts, roles, SSO or login throttling. A reverse proxy or access gateway can provide additional access controls.

Provider credentials stay on the server. Company hints, imported details and source excerpts are sent to the selected provider for research or generation. Review provider terms and data handling before uploading confidential information. CSV/manual contact entry does not verify an address.

Do not enable the synthetic workbook reference/MCP routes with private data. Keep `ENABLE_EXAMPLES=false`. `/health` is intentionally public and contains no record data.

If credentials are exposed, rotate them with the provider/host, restart the service as needed, review provider usage, and remove the exposed material. Deleting a Git file alone does not remove it from repository history.

Run dependency checks periodically; a clean audit is a point-in-time package check, not proof that the application has no vulnerabilities. See [known limitations](docs/LIMITATIONS.md).
