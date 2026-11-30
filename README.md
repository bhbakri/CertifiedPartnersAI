# Certified Partners — Outreach Workspace

One password-protected workspace for company research, review, email drafts and scoring profiles. This is a Node/Express service for the existing Render deployment.

## Deploy the update

1. Back up your existing repository and any saved server data.
2. Extract the ZIP and copy its contents into the root of your existing CertifiedPartnersAI repository, replacing matching files. `package.json`, `src` and `public` belong at the repository root, not inside an extra folder. Keep your existing secrets and saved data out of GitHub.
3. Commit and push. Keep Render's build command as `npm ci` and start command as `npm start`. Use Node 22 or later; `/health` is the health-check URL.
4. In Render Environment, keep/set `OPENROUTER_API_KEY` and `EMAIL_DEMO_KEY`. The latter is your chosen workspace password. A separate search-provider key is not required.
5. Configure durable storage as described below, then redeploy and open the site's base URL.

This package does not deploy itself or change your existing Render settings. `render.yaml` is an optional Blueprint; uploading it does not attach storage to an existing manually created service.

## Required persistence setup

The application saves each successful result immediately on the server. **For those files to survive Render redeploys/restarts, use an attached persistent disk.** With a disk mounted at `/var/data`, set:

```
RESEARCH_DATA_DIR=/var/data/research
DASHBOARD_STATE_FILE=/var/data/dashboard.json
```

The directory must actually be on persistent storage; setting an environment variable alone does not create a disk. Defaults are local `.runtime` files and are unsuitable for durable hosted storage. Keep the same paths across upgrades. If changing paths, copy your existing saved data first; the app does not migrate it automatically. Existing research records at the configured path appear in the new review queue.

Use one Node process/service instance with one writer. This version uses atomic JSON file writes, not a shared database, and does not support horizontal scaling. An always-running instance is needed for unattended batches; a suspended process cannot continue researching. Download backups regularly. JSON downloads are full exports; this release does not include a JSON restore interface.

## Workflow

1. Open **Company research**. Upload an Apollo CSV, check the detected columns, and preview the companies. Alternatively, add company names manually, with optional email and website hints.
2. Choose a scoring profile and start the batch. Up to 500 imported rows / 800,000 CSV characters are accepted per import, with two companies researched concurrently and up to five running batches. Duplicate company/website entries within a batch are combined and their contact hints retained; separate batches are not globally deduplicated.
3. Follow progress or leave the page. Processing runs on the server. Each success saves automatically and appears in **Review queue**, including low-score or uncertain matches. Failed items show errors and can be retried without repeating successful items.
4. Review supporting sources, confirm the company match, select and independently verify an email, and check suppression/opt-out status. Add your sender identity and approved offer description.
5. Choose an available model and generate a draft. Drafts save automatically in **Email drafts**. Edit, save and approve when ready. Approval does not send email.
6. Download CSV summaries (including draft text) or full JSON records from the workspace or batch page. Batch downloads contain successful saved results; job errors remain visible in batch details.

Pause stops new work; in-flight requests finish and save. Cancel discards pending jobs while preserving completed/in-flight results. After a server restart, interrupted batches are paused for explicit Resume. Completed records are recovered without repeating their research. An interrupted upstream request can still have incurred charges and may need repeating.

Changing review/contact/sender details invalidates the old draft. Approved drafts must be reopened before editing or regenerating. Scoring profiles are snapshotted at batch creation. Switching profiles does not silently change past results; use **Re-score open reviews** explicitly. Approved and rejected records are preserved by rescoring.

## Configuration

Copy `.env.example` to `.env` for local use, fill your own values, then run:

```
npm ci
npm test
npm start
```

- `OPENROUTER_API_KEY`: required for research and OpenRouter email generation, kept server-side.
- `EMAIL_DEMO_KEY`: required workspace password; all data/profile APIs require it.
- `RESEARCH_MODEL`: optional extraction model (default `openai/gpt-4o-mini`).
- `RESEARCH_SEARCH_MODEL`: optional search model; defaults to the research model. It must support the OpenRouter search workflow used by the engine.
- `OPENAI_API_KEY`: optional legacy email-generation provider; unnecessary when using OpenRouter.
- `PORT`: set automatically by Render; local default 3000.
- `ENABLE_EXAMPLES=true`: explicitly enables the old workbook examples/reference endpoints and workbook MCP tools. Leave unset for the real workspace. These sample tools do not expose the new research queue.

No API key is embedded in browser code. The workspace password stays in page memory; refresh requires login again. This shared-password workspace is intended for a small trusted team, not separate user accounts.

## Navigation and compatibility

The base URL opens the unified console. Previous `/research`, `/email-demo`, and `/scoring-rules.html` links redirect into its shared navigation. Fictional sample leads and standalone sample pages are hidden by default; their underlying data files remain for compatibility/testing. `/mcp` workbook tools and `/data`/`/templates` samples are disabled unless examples are explicitly enabled.

Apollo integration currently means importing its exported CSV files. No direct Apollo API sync, automated sending, or writeback is included. Imported emails are research hints, not proof of verification. Discovered facts require supporting source excerpts. Research can still be incomplete or incorrect; company identity and contact eligibility require human review. Company-fit scoring and the 12-category email-template score are separate measures. Missing buyer-intent evidence is not inferred from ordinary news.

## Validation

24 automated tests pass, including a mocked 100-company batch, concurrency limits, pause/resume, retry-only-failed, restart recovery, CSV parsing, evidence filtering, protected routes, profile persistence and the research-to-saved-draft flow. Tests mock paid providers; they do not establish live OpenRouter accuracy, cost or availability. A paid live request was not performed for this update.

## Saved prospects update

The review queue now includes only companies awaiting a company decision. It groups them using the scoring profile saved with each result: strong at or above `strongMin`, poor below `queueMin`, and needs review between those thresholds. Uncertain or missing company identities go to needs review; excluded industries go to poor. These are provisional fit groups, not guarantees of research accuracy. Conservative scoring can leave many companies below a threshold when buyer-intent or size evidence is missing.

Open a company and use **Save as prospect**, **Leave for later / Return to review**, or **Reject company**. These actions save notes and an optional follow-up date. Saved prospects are listed separately, earliest follow-up dates first. Dates are organizational fields; no reminder is sent automatically. No verified email is needed to save a prospect. Email-generation eligibility checks still apply when drafting.

Company decisions are separate from email draft stages. Saving a review, generating a draft or approving an email does not remove the company from saved prospects. Rejected companies remain available for reconsideration and cannot generate or approve outreach until reconsidered. Existing email drafts are retained when changing a company decision. Existing records without a company decision appear as pending review; legacy rejected records remain rejected. Older approved email drafts are not silently treated as approved companies.

Saved-prospect and rejected-company views download their own lists. CSV includes company decision, fit group, notes, follow-up date and draft text; JSON includes the complete saved record. Existing research files need no migration. Keep the same persistent storage paths during deployment.
