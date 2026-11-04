# Tencent MCP Server

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) · [Contributing](.github/CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

A unified Model Context Protocol (MCP) server for Tencent Cloud, exposing the
Tencent Cloud SDK as MCP tools. Similar in spirit to the AWS Agent Toolkit MCP
gateway, but for Tencent Cloud: one server, every service.

## Features

- **`call_tencent_api`** - call any Tencent Cloud API action through the official
  `tencentcloud-sdk-nodejs` (256 services: COS, CVM, TKE, CLS, CAM, STS, and more).
  Optional `version` parameter pins an older API version (e.g. `2021-08-20` for
  wedata's legacy v2021 API) instead of the newest installed SDK version.
- **`list_tencent_services`** - discover all supported services.
- **`list_service_actions`** - list versions and actions for a service.
- **`get_caller_identity`** - verify credentials and account (via STS).
- **`get_audit_policy`** - inspect the active safety policy.
- **`get_metadata_context`** - inspect the local `metadata.md` defaults and context.
- **`run_dlc_sql`** - run SQL on Tencent DLC (Data Lake Compute). Read-only
  statements (`SELECT`, `SHOW`, `DESCRIBE`/`DESC`, `EXPLAIN`, `USE`, `LIST`) run
  automatically and return result rows. Non-readonly statements
  (`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `DROP`, `ALTER`, `CREATE`, `MERGE`,
  `GRANT`, and other DDL/DML/DCL) require authenticated human approval.
- **`run_wedata_workflow`** - run/monitor a WeData workflow and report pass/fail.
  On failure it pulls error codes + log tail and produces a rule-based **Root
  Cause Analysis (RCA)** for users.
- **Unified HTTP layer** - the same server can run over **Streamable HTTP**
  (`/mcp`), so you get one localhost endpoint that any MCP client connects to.
- **Safety policy (deny-by-default)** - blocks destructive operations; only
  readonly actions and explicit allowlisted mutations can run.
- **Observability** - every call and every app log is written as a JSON line to
  a docker volume **and** pushed to embedded **Loki + Grafana** (single image, `5000`).
  No separate containers to juggle.
- **`GET /mcp/readme`** - agent cold-start briefing (what it is, tools, config, skills,
  example flows) — cures the "ask for region again" problem. Returns `text/markdown`
  (or `application/json` if `Accept: application/json`).
- **Skills** - drop `.md` files in `config/skills/` (single mount, recommended) or
  `skills/` (repo-tracked). Merged at runtime and injected into `/mcp/readme`.

## Quick start from Docker Hub

Published image: [mppnp/tencent-mcp on Docker Hub](https://hub.docker.com/r/mppnp/tencent-mcp)

**Prerequisites:** Docker + Compose plugin, Tencent Cloud `SecretId/SecretKey` (STS token optional).

**1. Download**

```bash
git clone https://github.com/mppnp/tencent-mcp.git && cd tencent-mcp
# or without git — just the compose + config:
# curl -O https://raw.githubusercontent.com/mppnp/tencent-mcp/main/docker-compose.yml
# curl -O https://raw.githubusercontent.com/mppnp/tencent-mcp/main/.env.example
```

**2. Configure secrets (credentials ONLY via file — never commit real values)**

```bash
cp .env.example .env
# edit .env: TENCENT_MCP_APPROVAL_USER/PASSWORD (for dangerous SQL), GRAFANA_ADMIN_PASSWORD, TENCENTCLOUD_REGION
# credentials ONLY via creds/credentials.json (env vars are disabled):
#   echo '{"secretId":"AKID...","secretKey":"...","token":"..."}' > creds/credentials.json && chmod 600 creds/credentials.json
# See "Credentials" and creds/README.md — no env vars, no tccli.
```

**3. Configure project context (no secrets)**

```bash
# edit config/metadata.md — defaults.region, wedata.project_id/workflow_id, dlc.data_engine_name/database
cat config/metadata.md
```

**4. Pull & run (single image, two ports)**

```bash
# The default image is mppnp/tencent-mcp:latest. Override TENCENT_MCP_IMAGE in .env only when using a different registry or tag.
docker compose pull   # single image: tencent-mcp (MCP 8000 + Grafana 5000 + Loki internal)
docker compose up -d
docker compose ps     # healthy (MCP + Grafana)
curl http://127.0.0.1:8000/healthz      # {"ok":true}
curl http://127.0.0.1:8000/mcp/readme   # agent briefing (cold-start cure)
open http://localhost:5000  # Grafana admin / $GRAFANA_ADMIN_PASSWORD (dashboards pre-baked)
open http://localhost:8000/mcp # MCP endpoint (for opencode.json / claude.json)
```

### Publish a release

The canonical image is published to **Docker Hub** under
[`mppnp/tencent-mcp`](https://hub.docker.com/r/mppnp/tencent-mcp). The
GitHub Actions release workflow also pushes a mirror to
**GHCR** (`ghcr.io/<owner>/tencent-mcp`) for every tag.

**Default in `docker-compose.yml`:** `mppnp/tencent-mcp:latest`. Override
`TENCENT_MCP_IMAGE` in `.env` to use a GHCR tag, a specific version, or your
own fork:

```bash
# .env
TENCENT_MCP_IMAGE=ghcr.io/your-org/tencent-mcp:0.2.0
```

To publish a new Docker Hub tag and update `latest`:

```bash
docker login
docker build -t mppnp/tencent-mcp:0.2.0 -t mppnp/tencent-mcp:latest .
docker push mppnp/tencent-mcp:0.2.0
docker push mppnp/tencent-mcp:latest
```

> Do not publish a customized image containing credentials or private
> metadata. The published image must always be a clean build from this
> repository.

To run the image without Compose (single image, no external Loki/Grafana):

```bash
docker run --rm --name tencent-mcp \
  -p 127.0.0.1:8000:8000 -p 127.0.0.1:5000:5000 \
  --env-file .env \
  -v "$(pwd)/config:/app/config:ro" \
  -v "$(pwd)/creds:/app/creds:ro" \
  -v tencent-mcp-logs:/app/logs \
  tencent-mcp:latest
# MCP:     http://localhost:8000/mcp + /mcp/readme + /healthz
# Grafana: http://localhost:5000 (dashboards pre-baked, Loki at localhost:3100 internal)
```

This is a **single-image stack** (multi-stage build: `node:build` → `grafana` + `loki` binaries → `node:runtime`):

| Port              | Endpoint                                    | Purpose                                   |
| ----------------- | ------------------------------------------- | ----------------------------------------- |
| `8000`            | `http://localhost:8000/mcp` + `/mcp/readme` | **MCP + agent briefing**                  |
| `5000`            | `http://localhost:5000`                     | Grafana (dashboards baked in)             |
| _(internal 3100)_ | `http://localhost:3100`                     | Loki (inside same container, not exposed) |

Logs are persisted to the named docker volumes `tencent_mcp_logs` (`/app/logs`),
`tencent_mcp_loki` (`/loki`) and `tencent_mcp_data` (`/var/lib/grafana`):
`audit.ndjson` (every API call) and `app.ndjson` (server/request logs).
The same records are pushed to Loki, so you can query them in Grafana without
reading volumes.

Dashboards are **baked into the image** (`/etc/grafana/provisioning` via multi-stage `COPY --from=grafana`).
PowerBI-style **Next/Previous** navigation links are in the header (`links`) plus a markdown
navigation bar on each dashboard (`Operations ↔ Report`). **Traffic over time** panels were
removed per user feedback. Loki datasource is pre-provisioned at `http://loki:3100` (also
`127.0.0.1` via `/etc/hosts` so single-image and legacy compose both work).

Grafana uses the named `tencent_mcp_data` volume, so UI edits survive restarts.
Provisioned defaults have `disableDeletion: true` + `allowUiUpdates: true`.

### Sharing the package and dashboards

The `tencent-mcp` image is **self-contained**: MCP + Grafana + Loki + dashboards in one
image (no extra `grafana/loki` pulls). Share the image alone and users get observability.

### Connecting an MCP client

Point any MCP client at the unified endpoint:

OpenCode (`opencode.json`):

```json
"mcp": {
  "tencent-mcp": {
    "type": "remote",
    "url": "http://localhost:8000/mcp"
  }
}
```

Claude Code (`~/.claude.json`):

```json
"mcpServers": {
  "tencent-mcp": {
    "type": "http",
    "url": "http://localhost:8000/mcp",
    "headers": {}
  }
}
```

The endpoint speaks the Streamable HTTP transport (supports SSE and JSON
responses). `GET /healthz` returns a simple health check. **NEW:** `GET /mcp/readme`
returns the agent briefing (see "Agent Readme & Cold Start" below).

### Viewing logs in Grafana (dashboards baked in)

1. Open `http://localhost:5000` (admin / `change-me`, override via `.env` `GRAFANA_ADMIN_PASSWORD` + `GRAFANA_ADMIN_USER`).
2. Loki datasource `loki` is auto-provisioned (`http://loki:3100`, `isDefault: true`) — no manual setup. Works inside single image via `/etc/hosts`.
3. Go to **Dashboards > Tencent MCP > Tencent MCP - Operations** (`uid: tencent-mcp-audit`, 15s refresh) or **Report** (`uid: tencent-mcp-report`, 30s). Use **Next → Report / ← Previous** in the top bar (also bottom markdown bar) to flip like PowerBI.
4. Panels (traffic-over-time removed):
   - **API calls / Success / Errors / Failed / Blocked / WeData failures** — `count_over_time` stats.
   - **Traffic by service** (donut), **Top errored service**, **Top blocked reasons**.
   - **Recent audit entries** — `{job="tencent-mcp-audit"} | json` — every call with redacted params.
   - **Success / Blocked / Error / Failed** — filtered logs per outcome.
   - **WeData failures** — RCA `verdict/category` + `log_excerpt` tail.
   - **Application errors** — `{job="tencent-mcp", level="error"} | json`.
5. **Explore (LogQL)** — same Loki datasource:
   ```logql
   {job="tencent-mcp-audit"} | json | service="dlc" and outcome="error"
   {job="tencent-mcp-audit"} |= "workflow_execution_id=exec-123"
   {job="tencent-mcp"} | json | level="error"
   {job="tencent-mcp-audit", outcome="blocked"} | json | line_format "{{.source.decision_reason}}"
   ```
   All audit records are also on volume `tencent_mcp_logs` (`/app/logs/audit.ndjson` + `app.ndjson`) as Loki source-of-truth fallback: `docker volume inspect tencent_mcp_logs` or `docker compose exec tencent-mcp cat /app/logs/audit.ndjson`.

### ELK alternative

ELK support has been removed. The single-image stack uses **Loki + Grafana** only.
If you need Elasticsearch, configure `TENCENT_MCP_ES_ENDPOINT` / `TENCENT_MCP_ES_INDEX` and
`TENCENT_MCP_LOGSTASH_HOST` / `TENCENT_MCP_LOGSTASH_PORT` — the app will push JSON lines to those sinks directly without an extra compose file.

## Project metadata

`config/metadata.md` is a human-editable JSON document in Markdown. Put stable,
non-secret context there so an MCP client can call tools without repeatedly
asking for the WeData project, workflow, region, or DLC engine:

```json
{
  "defaults": { "region": "ap-singapore" },
  "wedata": {
    "project_id": "p-xxxx",
    "workflow_id": "wf-xxxx"
  },
  "dlc": {
    "data_engine_name": "my-engine",
    "database": "analytics"
  }
}
```

Tool arguments override metadata. The file is cached by modification time and
reloaded automatically, so updating project context does not require a restart.
Use `get_metadata_context` to verify what the server loaded. Never put Tencent
credentials or tokens in this file; use `creds/credentials.json` only.

### Agent Readme & Cold Start (`GET /mcp/readme`)

Agents should `GET http://localhost:8000/mcp/readme` on startup **before** the first tool call.
It returns `text/markdown` (or JSON if `Accept: application/json`) with:

- What the MCP is, all 8 tools with purpose
- What can be done (example flows for `call_tencent_api` / `run_dlc_sql` / `run_wedata_workflow`)
- How to configure (`config/metadata.md`, `creds/credentials.json`, approval, skills)
- Current `metadata.md` snapshot + discovered skills (so the agent sees live context)
- Cold-start checklist (`/mcp/readme` → `get_metadata_context` → `get_caller_identity` → warmup)

This cures the "cold start" where the LLM asks for region/workflow/database again.
Pre-fill `config/metadata.md` defaults and the agent uses them silently.

```bash
curl http://localhost:8000/mcp/readme | head -n 40
curl -H "Accept: application/json" http://localhost:8000/mcp/readme | jq .readme
```

### Skills — `config/skills/` vs `skills/`

**Q: keep skills in same `config/` folder or in project `skills/`?**

- **`config/skills/` — RECOMMENDED for single-image users.** Same `./config:/app/config:ro`
  mount as `metadata.md`. No extra volume, survives `docker pull`, env-specific, private.
  Drop any `.md` there and it appears in `/mcp/readme` on next request (no restart).
- **`skills/` in repo — good for shared, versioned skills.** Committed, baked into image
  via `COPY skills ./skills` at build. Team templates, CI-visible.

Runtime merges both; `config/skills/` wins on name collision. See `config/skills/README.md`.

### Configuration volumes

The `./config:/app/config:ro` bind mount is the user-editable configuration
surface. Edit `config/metadata.md` **and** `config/skills/*.md` without rebuilding.
Environment settings remain in `.env`; credentials belong **only** in the
separate read-only `./creds` mount (see `creds/README.md`). Dashboards are **baked
into the image** via multi-stage (`COPY --from=grafana` + provisioning), so no
bind-mount needed for Grafana.

## Credentials — file only (`creds/credentials.json`)

> **Auth is ONLY via `creds/credentials.json`.** Env vars (`TENCENTCLOUD_SECRET_ID/_KEY/_TOKEN`) and `~/.tccli` are **disabled**.

Write credentials to `creds/credentials.json` (mounted `ro` at `/app/creds/credentials.json`, re-read every call by `mtime`):

```json
{
  "secretId": "AKID...",
  "secretKey": "...",
  "token": "<short-lived STS token — optional>"
}
```

- Overwrite atomically on rotation — **no `docker compose restart`** needed.
- Verify with `get_caller_identity` — reflects the new token immediately.
- `chmod 600 creds/credentials.json`; file is `.gitignored`/`.dockerignore`'d.
- On missing/invalid file the server returns `Missing Tencent Cloud credentials. Provide creds/credentials.json ...`.

See `creds/README.md`. No other auth method is supported.

## Safety policy

> Full reference: [`docs/POLICY_AND_PERMISSIONS.md`](docs/POLICY_AND_PERMISSIONS.md) — in-scope vs. manual overrides, with copy-paste `TENCENT_MCP_ALLOW_MUTATIONS` examples.

Deny-by-default. Each `call_tencent_api` is classified:

1. **Readonly prefix** (`Describe/Get/List/Head/Query/...` — see doc) → allowed.
2. **Dangerous prefix** (`Delete/Destroy/Terminate/...` — see doc) → blocked.
3. **Exact `service:Action` in allowlist** → allowed.
4. Otherwise → blocked.

Pre-allowlisted mutations (no override needed): `dlc:CreateTasks`, `wedata:CreateTriggerWorkflowRun`, `emr:StartJobs`, etc. (12 defaults + WeData authoring in compose). Everything else with a dangerous prefix or non-readonly requires `TENCENT_MCP_ALLOW_MUTATIONS="cos:putObject"` etc. See the doc for the full lists.

## WeData workflow runs + RCA

`run_wedata_workflow` runs a WeData workflow and tells you whether the pipeline
**passed or failed.** On failure it finds the error and explains the root cause.

```json
{
  "tool": "run_wedata_workflow",
  "mode": "run",
  "project_id": "p-xxxx",
  "workflow_id": "wf-xxxx"
}
```

- `mode: "run"` triggers the run (`wedata:CreateTriggerWorkflowRun`) and polls it.
- `mode: "monitor"` checks an existing run with `workflow_execution_id`.
- `wait: false` submits and returns the `workflow_execution_id` immediately; poll
  later with `mode: "monitor"`.

Result (summary):

```json
{
  "status": "failed",
  "passed": false,
  "workflow_execution_id": "exec-123",
  "failed_tasks": [{ "task_id": "t-1", "task_name": "daily_load", "state": "FAILED", "error_code": "EXEC_FAILED" }],
  "log_excerpt": "...Caused by: java.sql.SQLException: Connection refused...",
  "rca": {
    "verdict": "connectivity",
    "category": "connectivity",
    "confidence": "high",
    "probable_cause": "The task could not reach its dependency ...",
    "evidence": ["Connection refused"],
    "recommended_actions": ["Verify the data source host/port ...", "..."]
  }
}
```

The RCA categorizes common failure signatures (permission, SQL syntax, missing
tables/columns, data quality, resource/capacity, connectivity, partition/params,
timeouts) with abbreviated evidence and actionable remediation for users. The
full error log tail is included so analysts can dig deeper in WeData itself.

`wedata:CreateTriggerWorkflowRun` is allowlisted by default; all WeData reads
(`ListProjects`, `ListTriggerWorkflowRuns`, `ListTriggerTaskRuns`,
`GetTaskInstanceLog`) are readonly and always allowed.

## Running SQL on DLC

The `run_dlc_sql` tool submits SQL through DLC's `CreateTasks` API, polls the task
to completion, and returns the result rows for read queries.

```json
{
  "tool": "run_dlc_sql",
  "sql": "SELECT * FROM sales LIMIT 10",
  "database": "t2_makropro_checkout",
  "data_engine_name": "makro-bic-standard-dlc-01",
  "region": "ap-singapore"
}
```

### Read vs. mutating statements

The SQL is inspected before execution:

- **Safe / read-only** (auto-allowed): `SELECT`, `SHOW`, `DESCRIBE`/`DESC`,
  `EXPLAIN`, `USE`, `LIST`, `WITH` (unless it embeds a DML).
- **Dangerous / mutating** (require authenticated human approval): `INSERT`, `UPDATE`,
  `DELETE`, `TRUNCATE`, `DROP`, `ALTER`, `CREATE`, `REPLACE`, `MERGE`, `GRANT`,
  `REVOKE`, `VACUUM`, `OPTIMIZE`, `MSCK`, `REPAIR`, `LOAD`, `EXPORT`, `IMPORT`,
  `CALL`, and any unknown statement type.

If a mutating statement is submitted, the tool returns a
`human_approval_required` response and does not execute it. A human must use
the approval endpoint described below. Confirmed mutations and their SQL are audited.

```json
{
  "tool": "run_dlc_sql",
  "sql": "DROP TABLE IF EXISTS staging_tmp",
  "data_engine_name": "makro-bic-standard-dlc-01",
  "approval": "performed out-of-band by an authenticated human"
}
```

The same guard applies when submitting SQL through `call_tencent_api` using the
allowlisted `dlc:CreateTask` / `dlc:CreateTasks` / `dlc:CreateSparkSessionBatchSQL`
actions: dangerous SQL is rejected and placed into the human approval queue.

Note: DLC validates the task type against the engine -
`SparkSQLTask` for Spark engines, `SQLTask` for Presto engines. The tool resolves
the engine automatically and chooses the correct type.

### Human approval for dangerous SQL

Dangerous SQL is never executed from an MCP tool call. Configure approval
credentials in `.env`:

```env
TENCENT_MCP_APPROVAL_USER=operator
TENCENT_MCP_APPROVAL_PASSWORD=use-a-long-random-password
```

When the model submits dangerous SQL, the tool returns an `approval_id` and
`sql_sha256`. A human reviews the exact SQL first:

```bash
curl -u "$TENCENT_MCP_APPROVAL_USER:$TENCENT_MCP_APPROVAL_PASSWORD" \
  http://localhost:8000/approvals/APPROVAL_ID

curl -u "$TENCENT_MCP_APPROVAL_USER:$TENCENT_MCP_APPROVAL_PASSWORD" \
  -H 'content-type: application/json' \
  -d '{"approve":true}' \
  http://localhost:8000/approvals/APPROVAL_ID
```

Approval requests expire after five minutes and can be used only once. Without
approval credentials, dangerous SQL remains disabled. Keep the approval
endpoint on a private network or behind a TLS reverse proxy.

## Audit and log shipping

Every call is recorded as a JSON line (ECS-ish fields: `@timestamp`,
`event.outcome`, `host.hostname`, `user.name`, `source.*`) and pushed to the
configured sinks. Sensitive params (secretId, secretKey, token, password,
apikey, etc.) are redacted as `[REDACTED]` in audit records.

Local file (JSONL):

```bash
export TENCENT_MCP_AUDIT_FILE="/var/log/tencent-mcp/audit.ndjson"
```

Loki (embedded in single image, also used by `docker-compose.yml`):

```bash
export TENCENT_MCP_LOKI_ENDPOINT="http://localhost:3100"  # single image internal
# legacy multi: export TENCENT_MCP_LOKI_ENDPOINT="http://loki:3100"
export TENCENT_MCP_LOKI_TENANT=""          # optional tenant id
```

Elasticsearch (optional sink):

```bash
export TENCENT_MCP_ES_ENDPOINT="https://your-es:9200"   # required to enable ES
export TENCENT_MCP_ES_INDEX="tencent-mcp-audit"
export TENCENT_MCP_ES_API_KEY="base64key"
# or
export TENCENT_MCP_ES_USER="elastic"
export TENCENT_MCP_ES_PASSWORD="changeme"
```

Logstash (optional sink) accepts JSON-lines over TCP 5000:

```bash
export TENCENT_MCP_LOGSTASH_HOST="logstash"
export TENCENT_MCP_LOGSTASH_PORT="5000"
```

## Environment variables

| Variable                                                                  | Default                       | Purpose                                                        |
| ------------------------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------- |
| `TENCENT_MCP_CRED_FILE`                                                   | `/app/creds/credentials.json` | **ONLY** credential file (env creds disabled)                  |
| `TENCENTCLOUD_REGION`                                                     | `ap-singapore`                | Default region (all Tencent APIs incl. DLC/WeData)             |
| `TENCENT_MCP_HTTP_PORT`                                                   | unset → stdio                 | If set (or `MCP_TRANSPORT=http`), run HTTP                     |
| `TENCENT_MCP_HTTP_HOST`                                                   | `0.0.0.0`                     | HTTP bind host                                                 |
| `TENCENT_MCP_HTTP_PATH`                                                   | `/mcp`                        | MCP endpoint path                                              |
| `TENCENT_MCP_SESSION_IDLE_TIMEOUT_MS`                                     | `1800000`                     | Idle session cleanup                                           |
| `TENCENT_MCP_AUDIT_FILE`                                                  | -                             | JSONL audit file                                               |
| `TENCENT_MCP_LOG_FILE`                                                    | -                             | JSONL app log file                                             |
| `TENCENT_MCP_SKILLS_DIR`                                                  | `/app/config/skills`          | Skills folder (merged with `skills/`)                          |
| `TENCENT_MCP_LOKI_ENDPOINT` / `_TENANT`                                   | -                             | Loki push endpoint (`http://localhost:3100` internal)          |
| `GF_SERVER_HTTP_PORT`                                                     | `5000`                        | Grafana port (single image)                                    |
| `TENCENT_MCP_ES_ENDPOINT` / `_INDEX` / `_API_KEY` / `_USER` / `_PASSWORD` | -                             | Elasticsearch sink                                             |
| `TENCENT_MCP_LOGSTASH_HOST` / `_PORT`                                     | -                             | Logstash TCP sink                                              |
| `TENCENT_MCP_READONLY_PREFIXES` / `_DENY_PREFIXES` / `_ALLOW_MUTATIONS`   | defaults                      | Safety policy overrides (see `docs/POLICY_AND_PERMISSIONS.md`) |

## Requirements

- Node.js 18+ (local) or Docker (containerized)
- Tencent Cloud API credentials

## Running locally (no Docker)

```bash
npm install
npm run build

# credentials ONLY via file — env vars are disabled
echo '{"secretId":"AKID...","secretKey":"...","token":"..."}' > creds/credentials.json && chmod 600 creds/credentials.json

# stdio (default, e.g. for OpenCode/Claude Code local config):
node dist/index.js

# HTTP mode (unified endpoint on localhost:8000/mcp):
TENCENT_MCP_HTTP_PORT=8000 node dist/index.js
```

## COS support

Tencent COS uses a different (XML) API protocol than the rest of Tencent Cloud,
so it ships as a separate SDK (`cos-nodejs-sdk-v5`) with camelCase method names.
The server exposes it under the `cos` service automatically. The safety policy
applies to COS too: mutations such as `putBucket`, `putObject`, `deleteBucket`,
`deleteObject` are blocked by default (`delete*` matches the deny list).
Add explicit entries like `cos:putObject` to `TENCENT_MCP_ALLOW_MUTATIONS` only
if intended.

## Security

- Credentials ONLY via `creds/credentials.json` (env vars disabled). Never hardcode secrets.
- A deny-by-default safety policy blocks destructive/mutating actions unless
  explicitly allowlisted — see `docs/POLICY_AND_PERMISSIONS.md`.
- Every call is audited to file, Loki/Elasticsearch, and console with secrets
  redacted.
- The container runs as a non-root user and logs are kept on a docker volume.

## Test

```bash
npm test
```

## Documentation

- [`docs/POLICY_AND_PERMISSIONS.md`](docs/POLICY_AND_PERMISSIONS.md) — full
  policy reference: decision order, default readonly/deny prefixes, mutation
  allowlist, override keys.
- [`CHANGELOG.md`](CHANGELOG.md) — release notes.
- [`SECURITY.md`](SECURITY.md) — vulnerability reporting.
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) — community standards.
- [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md) — local dev, TDD, PR
  rules, integration test.
