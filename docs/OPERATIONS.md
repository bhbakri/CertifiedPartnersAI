# Operations, backups and recovery

## Daily operation

Use one Node process for each storage directory. Monitor failed jobs, provider usage, disk space and backup age. Keep provider spending limits appropriate to the team's workload. Pause affects future jobs; in-flight jobs may finish and be billed. Retrying a failed request can incur another charge.

On shutdown the runner stops starting work and persists running batches as paused. It allows in-flight work to finish within the shutdown deadline. After an interruption, startup reconciles saved job records and leaves interrupted work paused. Resume explicitly after reviewing job status. A completed batch may still contain failed jobs; inspect counts before assuming every company succeeded.

`/health` confirms the HTTP process responds. It does not validate credentials, available credits, storage durability or research accuracy. Use a controlled acceptance test after changes to hosting or models.

## Complete backup

The application has two data locations: `RESEARCH_DATA_DIR` and `DASHBOARD_STATE_FILE`. Back up both. Research contains company JSON, batch JSON and CSV-update before-images. Dashboard JSON contains profiles and active selection. UI JSON exports are useful evidence, but are not a full operational backup.

The snapshot tool reads only JSON, validates syntax, stores SHA-256 checksums, and excludes provider credentials. Snapshots still contain company and contact data; store them privately, encrypted at rest where possible, outside the app host. Keep a separate protected record of configuration and credentials. Checksums detect accidental corruption, not malicious changes by someone who can rewrite the manifest.

### Local or native installation

1. Pause batches, wait for in-flight work, and stop the application. Prevent other users from editing while preparing the backup.
2. From the project root, with the same storage environment as the service, run:

   ```sh
   npm run storage -- backup /secure-backups/workspace-2026-12-07 --offline
   ```

   The directory must not exist. On Windows, use a path such as `C:\Backups\workspace-2026-12-07`. `--offline` is your acknowledgment that writers are stopped; the script cannot remotely stop Render or detect every writer.

3. Copy the whole snapshot directory, including `manifest.json`, off the host. Restart the application and inspect it before resuming paused batches.

For systemd, `EnvironmentFile` is not automatically loaded in your terminal. Run the tool with the correct paths; it does not need the password or API key:

```sh
sudo systemctl stop certified-partners
sudo env RESEARCH_DATA_DIR=/var/lib/certified-partners/research DASHBOARD_STATE_FILE=/var/lib/certified-partners/dashboard.json /usr/bin/node /opt/certified-partners/scripts/storage.js backup /secure-backups/workspace-2026-12-07 --offline
sudo systemctl start certified-partners
```

Create the backup parent directory first if your server permissions require it. Never set a backup destination inside live storage. A failed backup may leave a partial directory; retain it for investigation and choose a fresh directory for another attempt.

### Docker installation

Stop the writer and use the same Compose project so the backup process mounts the existing volume:

```sh
docker compose stop workspace
docker compose run --rm --user root -v "$PWD/backups:/backups" workspace node scripts/storage.js backup /backups/workspace-2026-12-07 --offline
docker compose start workspace
```

These are POSIX-shell commands; run them on the Linux host. The backup directory is ignored by Git. Root is used only for the offline utility's bind-mount permissions; the web application still runs as `node`. Copy the snapshot off the host and restrict access.

### Render installation

Use Render's persistent disk snapshots plus an independent copy of application files. File-transfer and SSH availability depend on the service. Do not run the offline utility against an actively edited workspace. If stopping the service removes shell access, pause all work, block team edits and take a quiescent host-level copy using Render's documented transfer tools. Preserve the directory layout and validate JSON on a separate machine. See [Render disk transfer and snapshots](https://render.com/docs/disks).

Before any migration, verify that the copied records and dashboard JSON are readable. Do not rely on a backup that exists only on the disk you are about to replace.

## Restore a tool-created snapshot

1. Stop all writers. Keep current data and a copy of its configuration.
2. Set destination paths to a **new empty directory and absent dashboard file**. Do not restore over live records. The tool refuses nonempty destinations.
3. Restore:

   ```sh
   RESEARCH_DATA_DIR=/var/lib/certified-partners-restored/research DASHBOARD_STATE_FILE=/var/lib/certified-partners-restored/dashboard.json npm run storage -- restore /secure-backups/workspace-2026-12-07 --offline
   ```

4. Check ownership and permissions for the service user. Test with the corresponding release of the code. Verify record counts, contacts, notes, decisions, drafts, profiles and batch history.
5. Point the stopped service at the restored locations, then start it. The systemd example permits writes only under `/var/lib/certified-partners`; either adjust `ReadWritePaths` to the reviewed destination or move the restored tree there after moving the old tree aside. Keep the old tree until acceptance is complete.
6. Review paused batches before resuming. Never run old and new app processes against the same data.

For Docker, use a separate empty Compose project/volume for a restore rehearsal. Mount the snapshot read-only and run the utility as the `node` user against that volume. If permissions require administrative restoration, correct ownership to the container's `node` UID/GID before running the application.

Restore validates all manifest paths, JSON and checksums before writing. A filesystem failure during writing can leave a partial destination; use another empty destination after investigating. It does not merge snapshots or restore UI JSON exports. A raw host-level backup is restored by copying its research tree and dashboard file to fresh paths with the correct ownership, not by passing it to the manifest-based tool.

## Updates and rollback

1. Record the currently deployed Git commit, storage paths and environment variable names (not secret values in shared notes).
2. Pause/drain work and take a verified backup.
3. Install reviewed code; use `npm ci`, `npm run check`, `npm test` in a staging checkout.
4. Deploy one instance with the existing storage paths; verify counts and critical records.
5. If rollback is needed, stop the service. Restore the prior code release. If data compatibility is uncertain, restore its matching backup to fresh storage. Do not delete newer records: retain both copies for reconciliation.

This release makes no bulk migration or deletion of existing records. Existing file schemas remain readable. Startup may reconcile interrupted batch status; contact and CSV update operations intentionally record their changes.

## Troubleshooting

| Symptom                                  | Check / action                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Startup says `EMAIL_DEMO_KEY` is missing | Configure a real workspace password; the example placeholder is rejected                                                       |
| Login fails                              | Enter the workspace password, not the provider API key; refresh after rotating it                                              |
| Records disappear after redeploy         | Check both storage paths and the attached volume; stop writes and recover from backup                                          |
| Files exist but writes fail              | Check service user permissions and free disk space; do not reset storage                                                       |
| Startup fails on invalid JSON            | Preserve the damaged file and restore a verified copy; do not delete the whole directory                                       |
| Research fails with 401/402/429          | Check provider credentials, credits, quotas and account permissions                                                            |
| No source excerpts / invalid findings    | Check search model/tool support and returned evidence; retry only failed jobs after diagnosis                                  |
| Model dropdown is empty                  | Check provider catalog availability and `OPENROUTER_MODELS`; this dropdown controls email models                               |
| Company fit is unexpectedly low          | Check exact industry labels, supported employee counts and profile weights; public news does not add interest points           |
| CSV update is unmatched/ambiguous        | Confirm name/domain and duplicates; no new company is created in update mode                                                   |
| CSV preview is stale                     | Preview again; token expires after 15 minutes, restart or changes to matched records                                           |
| Draft changed during generation          | Reload company and review its new data; stale AI output is not saved over newer work                                           |
| Approval is blocked                      | Verify identity, selected contact/email and opt-out checks; replace placeholders, save edits and reconsider rejected companies |
| Batch paused after restart               | Inspect completed/failed jobs, then explicitly Resume; costs may exist for interrupted upstream calls                          |

Do not include credentials, full contact exports or source excerpts in public bug reports. Provide sanitized errors, release commit, Node version and reproduction steps.
