# Historical document — not current setup instructions

Retained for project history. Use the root README and current deployment guide. Dates, test counts, patch bases and feature descriptions below describe an earlier release.

---

# Company researcher — OpenRouter-only setup

Update for CertifiedPartnersAI main commit c1c6875 (Open Router Replacement), checked against GitHub. This is a patch: copy its contents into the existing project, replacing matching files and leaving everything else in place. Commit/push to the same repository. Render build: npm ci; start: npm start. package.json and package-lock.json add csv-parse for robust CSV import. No new server is needed. This ZIP includes the complete scraper patch, so it works whether or not you installed the earlier Tavily version.

## Required Render environment

| Variable | Value |
|---|---|
| EMAIL_DEMO_KEY | Keep your existing demo password. Protects research, import, history and records. |
| OPENROUTER_API_KEY | Your OpenRouter key. Used for web search, extraction and email generation. |

Those are the only required settings: one API key plus the existing demo password. EMAIL_DEMO_KEY is your own password, not another provider credential. SEARCH_API_KEY, SEARCH_PROVIDER and TAVILY_API_KEY are no longer used and may be removed. OPENAI_API_KEY is optional legacy support for direct OpenAI email drafts; remove it if you want only OpenRouter in the provider dropdown. Research always uses OpenRouter.

Optional RESEARCH_MODEL sets the extraction model (default openai/gpt-4o-mini). Optional RESEARCH_SEARCH_MODEL sets the search model (defaults to RESEARCH_MODEL). The search model must work with OpenRouter Responses and server tools; extraction requires strict JSON schema support. The email model dropdown remains available with existing OPENROUTER_MODEL / OPENROUTER_MODELS settings.

Search uses OpenRouter's openrouter:web_search server tool with its Exa engine. No Exa account/key is needed. Search and model usage are charged through OpenRouter; a ChatGPT subscription does not cover these calls. Ensure OpenRouter credits and workspace Server Tools permissions permit this engine. No live paid request was tested without your key.


## Workflow

1. Open /research, or Dashboard → Scraper runs → Open company researcher.
2. Enter the existing demo password.
3. Enter company name (required), email (optional), website (optional).
4. Choose a saved scoring profile, then Research this company.
5. Review identity notes, facts, exact supporting quotes, sources, provisional fit score and template completeness score.
6. Select a discovered contact/email. Confirm company identity, independent email verification and suppression checks before generating an email. Imported explicit opt-outs block generation even if the box is checked. Nothing is sent.
7. Enter sender details/approved offer and select an email provider/model. Show email brief / prompt, or Generate email draft.
8. Download research JSON or use Load saved research to reuse a result without another search.

An optional email helps disambiguate research but is not required for running research. Verified email and suppression review are needed for the direct email-generation step. Publicly listed emails are never automatically marked verified. General company greetings are supported. Selecting a contact changes the completeness score; the preliminary score displayed before selection deliberately excludes contact personalization.

## Apollo CSV

Apollo contact and company/account exports use configurable CSV columns. Export CSV from Apollo, enabling company name and whichever email/contact fields you have. Upload the file in the researcher. No Apollo API key or direct Apollo integration is required.

Automatic aliases recognize Company / Company Name / Account Name; Email; Website / Company Domain; First/Last/Full Name; Title; Corporate/Company/Work Direct Phone; email status, email opt-out, do-not-call, industry, employee count, location, revenue, LinkedIn, technologies and keywords. Use the displayed mapping controls for alternate headers. Blank mapping means ignore that field.

Supports UTF-8 BOM, quoted commas, multiline quoted cells and CRLF. Import up to 500 rows / 800 KB at a time; select and research one company at a time. Rows with the same normalized company name AND supplied website are grouped, keeping contacts. Companies with different supplied websites are not merged. Review grouping for namesakes. Blank company rows are reported and skipped. Invalid optional emails must be corrected before research. Original phone formatting remains text.

The examples/apollo-research-example.csv file is fictional and intended to test import only, not to demonstrate successful real-company research.

## Research and scoring behavior

Each run makes one OpenRouter Responses request with the openrouter:web_search tool, Exa engine, and limits of three tool calls/searches, five results per search, and fifteen total results. The model chooses its queries. The app keeps up to fifteen unique HTTP(S) citations with excerpts and uses a second OpenRouter Chat Completions request to extract structured facts. Search usage metadata is saved with the record.

Source text comes only from API citation annotations, never from the model's narrative answer or model-created URLs. Citations without excerpts are skipped. If no usable excerpts are returned, research stops before extraction and saves no new record. There is no Tavily fallback and no direct page fetching. No complete webpage retrieval is promised; search excerpts can omit contact details. Search tools are a beta API and may change.

Extracted facts must point to a retrieved source and have an exact quote containing their value. Unsupported quotes/values are discarded. This checks textual grounding, not the truth or freshness of the webpage, company identity, or the correctness of every interpretation. Human review remains necessary. The model may still omit information or misinterpret a source. Imported values are explicitly labeled user/Apollo input, not independently verified evidence.

Uses the SAME pure 0–100 scoring functions as the dashboard and saves a snapshot of the chosen profile. Only a single exact matching industry label is mapped into that profile's industry tiers. Only unambiguous exact employee counts feed size scoring. Ranges and revenue text remain evidence instead of guessed numbers; the existing profile's unknown-size behavior applies. Public news is not buying intent, so interest points remain zero. Score notes explain these limits. Exclusions and cooldown/approval behavior in the sample lead dashboard are not rewritten.

The existing 0–12 template-selection function chooses the email template from researched categories. Research does not invent a product-catalog match or prior relationship. User-supplied offer descriptions remain available to the email writer. Research records stay separate from fictional dashboard leads and workbook cases; there is no automatic Apollo write-back or email sending. The existing MCP tools still operate on workbook cases; this addition is available through the web research API/UI.

## Saved records and privacy

RESEARCH_DATA_DIR defaults to .runtime/research. JSON records contain inputs, contact details, excerpts, findings and profile snapshots, protected by the demo password through the API. They are not served as public static files. Requests and results are not logged by this implementation. Company search hints go to OpenRouter and its search engine; imported details and excerpts go through OpenRouter to the extraction model. Password is kept only in the current page field.

Render ephemeral storage can lose saved research/profiles on redeploy or restart. For durable storage, attach a persistent disk and set RESEARCH_DATA_DIR to its research directory and DASHBOARD_STATE_FILE to a file on that disk. Existing data is not migrated automatically between paths. Back up needed records before redeployment. There is no automatic retention deletion; remove unwanted JSON records from the protected storage when needed.

Two concurrent research runs and ten run attempts per minute per server process are allowed. The OpenRouter search request times out after 90 seconds and extraction after 60 seconds. A run can take longer than the earlier email-only speed measurements. Existing email-generation rate limits also apply. There is no hidden retry or fallback to a different billing provider.

## Checks performed

17 automated tests passed: Apollo parsing/mapping/grouping, quote/value/source validation, mocked OpenRouter-only requests and bounded search-tool configuration, provider failures, conservative scoring, review/suppression gates, protected record persistence and email-generation integration, plus all existing email, profile and MCP tests. DOM interaction check passed for research → brief → draft. Frontend syntax check passed. No live search, paid AI call, Render deployment or visual browser test was performed. New tests also cover citation formats, missing excerpts, incomplete search responses, and no-provider-fallback behavior.

Sources used for integration:
- https://knowledge.apollo.io/hc/en-us/articles/4409237712141-Export-Contacts-to-a-CSV
- https://knowledge.apollo.io/hc/en-us/articles/46465094177421-Export-Accounts-to-a-CSV
- https://openrouter.ai/docs/guides/features/server-tools/web-search
- https://openrouter.ai/docs/guides/features/structured-outputs
