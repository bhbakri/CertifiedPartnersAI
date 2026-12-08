# Certified Partners — Research & Outreach Workspace

A self-hosted workspace for importing company lists, researching public business information, reviewing evidence, saving prospects, and preparing email drafts. The sponsor controls research criteria and approves outreach. **The application never sends emails.**

This repository includes the frontend, Express backend, file storage, tests, and deployment configuration. No separate frontend build, database server, Apollo API key, or Tavily account is required. OpenRouter is required for new AI research; an optional direct OpenAI connection supports email generation only.

## Start here

| Goal                                        | Instructions                                                     |
| ------------------------------------------- | ---------------------------------------------------------------- |
| Run locally                                 | [Quick start](#quick-start) below                                |
| Deploy to Render, Docker, or a Linux server | [Deployment guide](docs/DEPLOYMENT.md)                           |
| Transfer existing records or recover data   | [Operations and backups](docs/OPERATIONS.md)                     |
| Train a user                                | [Workspace guide](docs/USER-GUIDE.md)                            |
| Change prompts, templates, scoring, or code | [Maintainer guide](docs/MAINTAINER.md)                           |
| Understand remaining limitations            | [Known limitations](docs/LIMITATIONS.md)                         |
| Complete the sponsor handoff                | [Handoff checklist](docs/HANDOFF.md)                             |
| Review this release and test evidence       | [Release notes](CHANGELOG.md) · [Validation](docs/VALIDATION.md) |

## Quick start

Use Node.js **22.16 or newer** and npm. Node 22 is the deployment baseline; CI checks Node 22 and 24. A supported Node installation must provide `--env-file-if-exists`.

1. Clone the sponsor's copy of the repository, or extract the handoff ZIP. Open a terminal in the folder containing `package.json`.
2. Install dependencies:

   ```sh
   npm ci
   ```

3. Copy `.env.example` to `.env`:

   ```sh
   # macOS / Linux
   cp .env.example .env
   ```

   ```powershell
   # Windows PowerShell
   Copy-Item .env.example .env
   ```

4. Edit `.env`. Set `EMAIL_DEMO_KEY` to a private workspace password and `OPENROUTER_API_KEY` to the sponsor's OpenRouter key. A password can be generated with the following command in either shell:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   The password unlocks the workspace; the API key pays for AI requests. They are different values. Keep `.env` out of Git and share secrets through a password manager. Without an OpenRouter key, saved-record review, profiles, imports for updates, and exports can still operate; new research cannot.

5. Check and launch:

   ```sh
   npm run check:config
   npm run check
   npm test
   npm start
   ```

6. Open `http://localhost:3000` and enter the workspace password. `http://localhost:3000/health` should return `{"status":"ok"}`. Tests use synthetic fixtures and mocked providers, not paid AI calls. The health endpoint checks the HTTP process, not provider billing or research accuracy.

## Deploy your own instance

### Render

Create a **Web Service** connected to the sponsor-owned repository. Set:

| Setting               | Value                                           |
| --------------------- | ----------------------------------------------- |
| Runtime               | Node; Node version 22                           |
| Build command         | `npm ci --omit=dev`                             |
| Start command         | `npm start`                                     |
| Health-check path     | `/health`                                       |
| Workspace password    | `EMAIL_DEMO_KEY`                                |
| Provider key          | `OPENROUTER_API_KEY`                            |
| Persistent disk mount | `/var/data`                                     |
| Research storage      | `RESEARCH_DATA_DIR=/var/data/research`          |
| Profile storage       | `DASHBOARD_STATE_FILE=/var/data/dashboard.json` |
| Examples              | `ENABLE_EXAMPLES=false`                         |

A persistent disk requires an eligible paid Render service. Setting paths alone does not create storage. `render.yaml` offers a new paid service Blueprint with a disk; review the plan before using it. **For an existing deployment, back up and migrate data before changing paths or attaching storage.** Follow [the full Render instructions](docs/DEPLOYMENT.md#render).

### Your own server

The supplied Dockerfile and Compose file run one non-root application container with a persistent named volume:

```sh
docker compose up -d --build
docker compose logs --tail=50 workspace
```

Prepare `.env` first. The service is available on the server at `http://127.0.0.1:3000`. Use the HTTPS reverse-proxy instructions for remote access. Alternatively, use the included systemd service for a native Linux installation. See [Deployment](docs/DEPLOYMENT.md) for both routes, updates and validation.

## Storage and operating model

Run **one application process and one instance** per data directory. This release stores JSON files, not a shared transactional database. Do not enable clustering or horizontal scaling.

| Data                                          | Default local location                |
| --------------------------------------------- | ------------------------------------- |
| Research records, contacts, decisions, drafts | `.runtime/research/<id>.json`         |
| Batch history and job progress                | `.runtime/research/batches/<id>.json` |
| Before-images of CSV updates                  | `.runtime/research/update-backups/`   |
| Scoring profiles and active profile           | `.runtime/dashboard.json`             |

Keep both configured storage paths unchanged across updates. Code ZIPs do not contain live records. UI JSON exports contain company records, but not a complete operational backup of profiles and jobs. Use [offline snapshots and restore](docs/OPERATIONS.md) for migration. The restore tool refuses to overwrite existing data.

## What the workspace supports

- Apollo-compatible CSV intake and manual company input; up to 500 rows and 800,000 CSV characters per import.
- Two concurrent company research jobs across up to five running batches.
- Evidence-backed findings, public business contacts, manual contacts, and local CSV supplements for existing records.
- Separate company-fit and email-information scores, editable scoring profiles, and explicit local rescoring.
- Review queue, saved prospects, rejected companies, draft editing/approval, and CSV/JSON exports.
- Human confirmation of identity, email verification and suppression checks before drafting.

Research uses OpenRouter web search followed by structured extraction. Research models are configured on the server; the UI model selector applies to email drafts. The email catalog is filtered for structured-output support and can be restricted with `OPENROUTER_MODELS`.

Apollo integration means **CSV exchange**, not direct API synchronization or automated sending. CSV update mode supplements companies already stored on this instance; unmatched or ambiguous companies are left unchanged. It does not recreate a previously researched company that is absent from this server.

## Commands

| Command                                          | Purpose                                                  |
| ------------------------------------------------ | -------------------------------------------------------- |
| `npm start`                                      | Validate configuration and start the service             |
| `npm run dev -- --port 3001`                     | Start on another port; no automatic reload               |
| `npm run check:config`                           | Check settings without revealing keys or calling AI      |
| `npm run check`                                  | Check JavaScript syntax                                  |
| `npm test`                                       | Run provider-mocked regression tests                     |
| `npm run format` / `npm run format:check`        | Format / check maintained source and docs                |
| `npm run storage -- backup DIRECTORY --offline`  | Snapshot configured JSON storage with the app stopped    |
| `npm run storage -- restore DIRECTORY --offline` | Restore a snapshot to empty storage with the app stopped |

`npm run example` is a local synthetic workbook demonstration. It does not use current researched companies.

## Security and ownership

This is a shared-password workspace for a small trusted team. It does not provide individual accounts, permissions, SSO, password recovery, or a per-user audit trail. Use HTTPS and restrict network access as appropriate. Provider credentials remain on the server; authorized users can initiate billable requests. Configure provider budgets and an optional model allowlist.

The sponsor owns deployment, billing, backups, access and future maintenance after handoff. Student contributors are not an ongoing support service. See [Handoff](docs/HANDOFF.md) for the acceptance checklist and [Limitations](docs/LIMITATIONS.md) before expanding use.

Legacy workbook examples and MCP endpoints are disabled by default. Do not enable them with confidential workbook data. Earlier patch instructions are retained as clearly marked history in `docs/archive/`; use this README and linked guides for current installation.
