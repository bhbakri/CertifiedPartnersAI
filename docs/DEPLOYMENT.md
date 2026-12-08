# Deployment guide

## Prerequisites and decisions

Choose one deployment route: Render, Docker on your server, or native Linux/systemd. Use a sponsor-owned repository and provider account. Obtain a workspace password, an OpenRouter API key with credits and search access, and durable storage. Set up DNS and HTTPS for your own server. No real credentials belong in this repository.

Model availability and tool support can change. Research requires both the OpenRouter Responses web-search workflow and structured JSON extraction. Confirm these capabilities with a small, budgeted acceptance run after deployment. There is no automatic provider fallback.

## Render

### New service

1. Put the complete project in the sponsor's Git repository. `package.json`, `src/` and `public/` must be at its root. Do not upload an extra enclosing ZIP folder.
2. Create **New → Web Service**, connect that repository and choose the intended branch. Use a paid instance supporting a persistent disk. Keep one instance.
3. Set build command `npm ci --omit=dev`, start command `npm start`, health path `/health`, and Node version `22`.
4. Set `NODE_ENV=production`, `EMAIL_DEMO_KEY`, `OPENROUTER_API_KEY`, and `ENABLE_EXAMPLES=false`. Let Render provide `PORT`.
5. Add a persistent disk at `/var/data`. Set `RESEARCH_DATA_DIR=/var/data/research` and `DASHBOARD_STATE_FILE=/var/data/dashboard.json`.
6. Deploy. Check logs, open `/health`, unlock the root page and complete the acceptance checklist below.

Alternatively create a Blueprint from `render.yaml`. It declares a Starter service and a 1 GB disk; confirm current charges in Render before proceeding. Secrets marked `sync: false` must be supplied in the dashboard. The Blueprint is for a new deployment and is not an existing-data migration procedure.

### Existing Render service

Preserve its service, attached disk, environment variables and configured paths. Copy the new code into the existing repository without replacing local secrets or saved storage. Back up first, run checks, then commit and deploy the intended branch. Confirm counts and records after restart.

**If data is currently on ephemeral storage:** do not redeploy, change paths or attach a disk until you have copied it off the instance. Disk attachment itself can trigger a deploy. Pause all batches, let in-flight jobs finish, prevent team edits and use the host's file-transfer/SSH facilities to copy the research directory and dashboard JSON off the server. A UI export is also useful, but it does not include all profiles and batch state. If offline access is unavailable, take a quiescent copy and validate all JSON; the snapshot CLI's `--offline` flag must not be used to imply that a running server is stopped. After attaching storage, copy the saved files to the new paths before starting normal use. See Operations for restore options.

Render services use ephemeral storage unless a persistent disk is attached. Only files beneath its mount path survive redeploys. Disk-backed services run as one instance and may have brief deployment downtime. See the official [disk guide](https://render.com/docs/disks).

## Docker on your own server

Install Docker Engine and Compose using the [official instructions](https://docs.docker.com/engine/install/). Copy or clone the repository, create `.env` from `.env.example`, and set the password and API key.

```sh
docker compose build
docker compose up -d
docker compose ps
docker compose logs --tail=50 workspace
curl http://127.0.0.1:3000/health
```

Compose binds the host port to loopback, mounts the named `workspace-data` volume and runs the app as the image's non-root `node` user. It sets persistent paths inside the container regardless of the local-development paths in `.env`. Keep the Compose project name/folder stable so updates use the same volume. Do not run `docker compose down -v`: that removes volumes and saved data.

The supplied environment-file approach requires a protected `.env` (for example, mode `600` on Linux) and trusted server/Docker administrators. The app does not implement `*_FILE` secret loading; a Docker secret mount alone is not sufficient to configure it.

For public access, install a reverse proxy on the same host. Copy the contents of `deploy/Caddyfile.example` into your Caddy configuration and replace the hostname. Point DNS at the host, allow ports 80 and 443, and keep port 3000 private. Validate/reload Caddy using its installation's service instructions. [Caddy reverse proxy guidance](https://caddyserver.com/docs/quick-starts/reverse-proxy) explains hostname-based HTTPS.

To update: pause batches, wait for current jobs, take a backup, install the reviewed release, then run `docker compose up -d --build`. Check data before resuming batches. For backups, follow the Docker commands in Operations.

## Native Linux with systemd

This route assumes a Linux administrator, systemd, and a system-wide Node 22 installation at `/usr/bin/node`. Check `command -v node`; edit the service file if the installed path differs. Do not depend on an interactive shell's version manager.

1. Create a dedicated service account and storage directory:

   ```sh
   sudo useradd --system --home /opt/certified-partners --shell /usr/sbin/nologin certified-partners
   sudo install -d -o certified-partners -g certified-partners -m 700 /var/lib/certified-partners
   ```

2. Install the reviewed repository into `/opt/certified-partners`. From there run `npm ci --omit=dev`. Make code readable by the service account; keep runtime writes in `/var/lib/certified-partners`.
3. Create `/etc/certified-partners.env`, owned by root with permissions `600`. Include:

   ```dotenv
   EMAIL_DEMO_KEY=YOUR_GENERATED_WORKSPACE_PASSWORD
   OPENROUTER_API_KEY=YOUR_PROVIDER_KEY
   PORT=3000
   RESEARCH_DATA_DIR=/var/lib/certified-partners/research
   DASHBOARD_STATE_FILE=/var/lib/certified-partners/dashboard.json
   ENABLE_EXAMPLES=false
   SHUTDOWN_TIMEOUT_MS=10000
   ```

4. Install and start the service:

   ```sh
   sudo cp deploy/certified-partners.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now certified-partners
   sudo systemctl status certified-partners
   sudo journalctl -u certified-partners -n 50 --no-pager
   curl http://127.0.0.1:3000/health
   ```

5. Configure HTTPS using the reverse-proxy instructions above. The systemd service binds only to loopback and only permits writes in `/var/lib/certified-partners`.

Update by stopping the service after batches drain, taking a backup, installing reviewed code and dependencies, and starting it again. Set ownership of restored files to `certified-partners` before startup. Record the release commit and backup used for each update.

## Configuration reference

| Variable                | Purpose / default                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `EMAIL_DEMO_KEY`        | Required shared workspace password; historical name retained for compatibility               |
| `OPENROUTER_API_KEY`    | Research and OpenRouter email credentials; required only for those paid operations           |
| `PORT`                  | HTTP port, default `3000`; Render sets it                                                    |
| `HOST`                  | Bind address, default `0.0.0.0`; use `127.0.0.1` for native reverse-proxy hosting            |
| `NODE_ENV`              | Set `production` on hosted instances                                                         |
| `RESEARCH_DATA_DIR`     | Research, batches and update backups; default `.runtime/research`                            |
| `DASHBOARD_STATE_FILE`  | Profile state; default `.runtime/dashboard.json`                                             |
| `RESEARCH_MODEL`        | Extraction model, default `openai/gpt-4o-mini`                                               |
| `RESEARCH_SEARCH_MODEL` | Search model, defaults to `RESEARCH_MODEL`                                                   |
| `OPENROUTER_MODEL`      | Default email model, default `openai/gpt-4o-mini`                                            |
| `OPENROUTER_MODELS`     | Optional comma-separated allowlist for the email dropdown; not a research allowlist          |
| `OPENAI_API_KEY`        | Optional direct OpenAI email provider                                                        |
| `EMAIL_MODEL`           | Direct OpenAI email model, default `gpt-4o-mini`                                             |
| `ENABLE_EXAMPLES`       | Only literal `true` enables public synthetic reference/workbook tools                        |
| `ALLOWED_ORIGINS`       | Comma-separated browser origins for optional workbook MCP; not workspace login               |
| `SHUTDOWN_TIMEOUT_MS`   | Graceful shutdown budget, default `10000`, range `1000–300000`; host deadline may be shorter |

Restart after changing environment variables. The research and email model settings are independent. Do not assume the email dropdown changes the research model.

## Acceptance checklist

- `/health` returns 200; missing or incorrect workspace password cannot read `/api/research/history`.
- Correct login loads profiles and the expected number of saved companies.
- CSV preview works; update mode does not start paid research.
- A test manual contact persists after a controlled restart and appears in CSV/JSON downloads.
- One approved, budgeted live research request returns sources, findings and a saved record. Do not mark an address verified merely because the model found it.
- One eligible draft can be reviewed, edited and saved. No email is sent.
- A snapshot can be restored to a separate empty test directory, with matching record counts and profiles.
- The sponsor has repository, hosting, provider and backup access independent of student accounts.

## External references

- [Render Node/Express deployment](https://render.com/docs/deploy-node-express-app)
- [Render Blueprint fields](https://render.com/docs/blueprint-spec)
- [Render persistent disks](https://render.com/docs/disks)
- [Docker Engine installation](https://docs.docker.com/engine/install/)
- [Caddy reverse proxy and HTTPS](https://caddyserver.com/docs/quick-starts/reverse-proxy)

Provider/host instructions may change; confirm plan availability and permissions in the sponsor's account. This release has not been deployed to that account as part of the handoff preparation.
