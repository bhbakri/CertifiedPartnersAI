# Historical document — not current setup instructions

Retained for project history. Use the root README and current deployment guide. Dates, test counts, patch bases and feature descriptions below describe an earlier release.

---

# Contact extraction and existing-company CSV updates

## Install on the existing Render service

This package contains only changed/new files, based on repository commit 348afd60355f7ab5a25a801575bb0337ca48af8d. Merge its folders into your existing CertifiedPartnersAI checkout; do not replace or delete the entire project directory. Commit and push the changes to the branch used by Render, then let the same service redeploy. No dependency, build-command, API-key, or environment-variable change is required.

Before deployment, download a complete JSON export and confirm your existing RESEARCH_DATA_DIR is on the Render persistent disk. Keep the same disk and directory configuration. This update neither clears nor migrates existing records. Persistent storage is still required to retain runtime data across deployments. Never upload runtime records, passwords, or API keys to GitHub.

After deployment, refresh the page once. Unsaved staged CSV lists must be imported again after refreshing.

## What changed

- The research prompt explicitly extracts literal business emails, names, job titles and phones, and requests contact-page evidence. Person-specific facts must include the person's name in the supporting quote. Unsupported name associations are dropped while supported literal values are retained.
- A deterministic fallback recovers literal company-domain emails from saved official-company excerpts, without inventing addresses or assigning them to people. General/unassigned addresses are distinguished from named individuals.
- Research, Apollo/CSV and manual contact fields are combined for the review dropdowns. Origin labels remain visible; all new contacts remain unverified.
- The company review page supports multiple manual contacts with name, job title, email, optional phone, and source/notes. Add/edit/remove operations use local storage only.
- The research page offers Start new research or Update existing records. The latter previews local CSV supplements and requires confirmation. It never starts a research batch or calls an AI/search service.
- The CSV-import disabled-Start-button bug is fixed. A disabled button no longer always shows a busy cursor.

## Recover emails from the 19 existing results

Open each saved company's review page and click **Recover emails from saved sources · no credits**. This scans only the excerpts already stored. It cannot recover contact-page content that was never retrieved, or identify a person from an email address alone. Third-party-domain addresses are not automatically recovered by this fallback. Use a manual contact or CSV supplement for independently established details.

## Manual contacts

Open a company, expand **Add contact manually**, enter the fields, and choose **Save contact**. Existing manual contacts have Edit and Remove buttons. These actions do not rerun research. Research-derived facts remain intact. Editing or removing the selected manual contact resets its review verification checks and reopens an approved draft while retaining the draft text. Removing a manual entry does not delete independent research/CSV evidence for the same contact.

## Update existing companies with a CSV

1. On Company research, select **Update existing records · no API credits**.
2. Choose and import the CSV. Check column mapping and choose Apply mapping if needed.
3. Click **Preview existing-record updates**. Expand Incoming values to inspect additions.
4. Review matched, proposed-update, duplicate, unmatched, ambiguous and invalid groups.
5. Confirm the company updates. Unmatched/ambiguous/invalid groups are skipped, not created or researched. Review flagged matches manually through the links. Correct the CSV identifiers and preview again if necessary.

Matching ignores case/punctuation in company names and normalizes website URLs to domains (including www). An exact name/domain match is preferred; a unique non-conflicting name or domain may match. Conflicting domains and multiple saved matches are never chosen silently. No fuzzy matching or automatic merging/deletion of existing company records occurs.

Limits remain 500 CSV rows and 800 KB. All CSV rows participate in update previews; edit the file to remove rows. The batch scoring-profile selector is irrelevant in update mode: each record keeps its own saved profile. Previews expire after 15 minutes or a server restart; changed records require a new preview. Preview summaries count company groups; several contact rows may update one saved record.

Suggested columns:
Company Name, Website, Full Name, Job Title, Email, Phone, Source or notes, Industry, Employees, Location, Annual Revenue, Technologies, Keywords

Names, emails and phones should be entered one contact per row. General company addresses can use an empty Full Name. Blank values never erase saved values. Conflicting company facts are appended as labeled CSV supplements for human review, not silently substituted. Exact employee counts are used locally; ranges remain text. Email Status does not grant email verification. Opt-out flags remain blocking and are not erased by later blank/no values.

## Data and drafts

Original research facts and sources are preserved. CSV supplements use supplemental_facts and input.imported; manual entries use manual_contacts. Company-fit and information scores recalculate locally under the original profile. Contact selection can change the email template information score.

Prospect decisions, follow-up dates and notes remain saved. Draft text is retained after updates and review changes. Updated company data or selected-contact edits can require draft re-review/reapproval; review the draft, save edits, and confirm the contact checks before approval. No emails are sent automatically.

Bulk confirmations retain before-images in RESEARCH_DATA_DIR/update-backups/<update-id> and reject stale previews. Synchronous write failures roll back the attempted writes. Backups aid recovery; a process crash or disk failure still requires inspecting the backup and exported records. No automatic restore UI is included.

## Exports

JSON retains all raw research, supplemental facts, imported rows, workflow, and manual contacts. CSV now has one row per contact, rather than one row per company, preserving name/email/title/phone relationships. It includes contact origins and notes, company details, decisions, drafts and Manual contacts JSON. A company with no contacts still produces one row. Reimport a CSV using Update existing records; unmatched records are flagged, not restored as new research records. This is supplementation, not a full JSON/CSV backup-restore feature.

## Validation

All 27 Node tests pass. New tests cover literal recovery, evidence association, matching, duplicate imports, stale previews, contact CRUD, verification, source/draft/decision preservation, restart persistence and CSV/JSON exports. An additional DOM interaction test exercised import, preview/confirm, manual add/edit/remove, contact dropdowns and recovery. It used local fixture records and no API keys. No paid research or generation requests were made; no live records were modified.

A full browser rendering check was unavailable because the local Chromium installation was missing and its download was blocked. DOM interaction and server integration tests passed. Live search extraction improvement still requires evaluation with real returned excerpts; this update does not claim a measured improvement in email discovery rate.
