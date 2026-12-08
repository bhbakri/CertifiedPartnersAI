# Workspace user guide

## Access

Open the deployment's base URL and enter the workspace password provided by its administrator. It is not an AI provider key. Refreshing or locking the workspace clears the in-memory login; it does not delete saved records.

## Research a list

1. Open **Company research**. Choose **Start new research** and upload an Apollo CSV, or add a company name manually. Email and website hints are optional and help distinguish similar names.
2. Review column mapping. Company name is required. Supported contact columns include full name or first/last names, job title, email and phone. Other supported fields include industry, employees, location, revenue, LinkedIn, technologies, focus and suppression flags. Exported Apollo column labels can vary; use **Adjust column mapping** when needed.
3. Check the prepared list and choose a scoring profile. Imports accept up to 500 rows and 800,000 CSV characters. Within a new batch, duplicate company/website entries are grouped; separate batches can create repeated research records.
4. Click **Start research batch**. This incurs OpenRouter usage. Up to two companies run at a time. Successful records save automatically; failures remain visible in batch history.
5. Review progress. Pause stops pending work; in-flight jobs finish. Cancel preserves completed results and cancels remaining pending jobs. Retry failed items only when ready to incur another request.

## Review and save a prospect

Open a company from **Review queue**. Inspect the findings and supporting sources, not just its fit score. Strong/needs review/poor are provisional groups based on the saved profile and identity confidence.

Use **Save as prospect**, **Leave for later**, or **Reject company** and add notes/follow-up date as useful. Saving a prospect needs no verified email. The date organizes the list; it does not send reminders. Rejected companies remain available for reconsideration. Company decisions never send emails.

## Add or update contacts without AI credits

On the company page, use **Add contact manually**. Enter full name, job title and email; phone and notes/source are optional. Save, edit or remove manual contacts as needed. Contacts appear in recipient selectors and exports with provenance. Adding an address does not verify it. Editing a selected manual contact resets its relevant verification checks.

**Recover emails from saved sources · no credits** scans stored official-company excerpts only. It does not browse new pages and cannot recover text that was never saved. An address recovered without a supported name relationship stays unassociated/general until reviewed.

## Supplement existing records by CSV

1. Choose **Update existing records** on Company research before importing.
2. Upload the CSV and check mappings. Include company name and website where possible, plus contacts or supported company fields. Multiple contact rows can match one company.
3. Preview the proposed changes. Inspect matched updates, duplicates, ambiguous matches and unmatched rows.
4. Confirm only after reviewing the preview. Blank fields do not erase data; new values supplement existing facts. Ambiguous/unmatched rows are not applied. Existing notes, decisions, research and draft text are preserved, although affected drafts may require review again.

This workflow does not use AI credits. It matches normalized names and website domains. It does not create absent company records or import an external research archive as new records. Preview tokens expire after 15 minutes, a restart, or conflicting edits; generate a new preview if asked.

## Create an email draft

1. Select a contact and the matching email. Independently verify the company identity and address, and check suppression/opt-out records. Check only the confirmations you actually completed, then **Save review**.
2. Enter your sender name, company and approved offer description. Do not invent product capabilities for a demonstration.
3. Choose provider/model and **Generate email draft**. This incurs provider usage. The model menu controls email writing; research models are configured by the administrator.
4. Read the subject/body, correct factual or wording issues, replace all placeholders, then **Save edits** and **Approve draft** when ready.
5. Copy or export the draft for the sponsor's approved sending workflow. Nothing sends automatically. Reopen an approved draft before editing or regenerating it.

A low information score produces a simpler template. It counts distinct categories, not total contacts or length of source text. Company fit is a separate score.

## Profiles and exports

Create a new scoring profile when testing different target markets rather than altering the sponsor's baseline. Weights must total 100. Review industry labels, size bands and thresholds, then activate the intended profile. **Re-score open reviews** recalculates locally without research charges; approved drafts and rejected companies are preserved.

Download CSV for spreadsheet review/contact rows and JSON for complete company records. Saved-prospect/rejected views export their own lists. CSV may have multiple rows per company when it has several contacts. Neither format is a complete system backup; ask the administrator for the operational backup process.

For errors and recovery, see [Operations](OPERATIONS.md). Shared-password users have the same workspace access; coordinate changes with teammates.
