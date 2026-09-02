# Tencent MCP Server

A unified Model Context Protocol (MCP) server for Tencent Cloud, exposing the
Tencent Cloud SDK as MCP tools. Similar in spirit to the AWS Agent Toolkit MCP
gateway, but for Tencent Cloud: one server, every service.

## Features

- **`call_tencent_api`** - call any Tencent Cloud API action through the official
  `tencentcloud-sdk-nodejs` (256 services: COS, CVM, TKE, CLS, CAM, STS, and more).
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
  a docker volume **and** pushed to a lightweight **Loki + Grafana** stack
  (ELK available as an opt-in alternative).

## Quick start from Docker Hub

**Prerequisites:** Docker + Compose plugin, Tencent Cloud `SecretId/SecretKey` (STS token optional).

**1. Download**
```bash
git clone https://github.com/YOUR_ORG/tencent-mcp.git && cd tencent-mcp
# or without git — just the compose + config:
# curl -O https://raw.githubusercontent.com/YOUR_ORG/tencent-mcp/main/docker-compose.yml
# curl -O https://raw.githubusercontent.com/YOUR_ORG/tencent-mcp/main/.env.example
```

**2. Configure secrets (pick ONE — never commit real values)**
```bash
cp .env.example .env
# edit .env: TENCENTCLOUD_SECRET_ID/SECRET_KEY/TOKEN, TENCENTCLOUD_REGION,
# TENCENT_MCP_APPROVAL_USER/PASSWORD (for dangerous SQL), GRAFANA_ADMIN_PASSWORD
# For short-lived STS prefer rotating file (zero restart):
#   echo '{"secretId":"AKID...","secretKey":"...","token":"..."}' > creds/credentials.json
# See "Injecting short-lived credentials" and creds/README.md for 3 options.
```

**3. Configure project context (no secrets)**
```bash
# edit config/metadata.md — defaults.region, wedata.project_id/workflow_id, dlc.data_engine_name/database
cat config/metadata.md
```

**4. Pull & run (Loki + Grafana prebuilt)**
```bash
# If using a different Docker Hub namespace, set in .env: TENCENT_MCP_IMAGE=YOUR_DOCKERHUB_USERNAME/tencent-mcp:0.1.0
docker compose pull   # pulls tencent-mcp + grafana/loki:3.4.2 + grafana:11.5.2
docker compose up -d
docker compose ps     # all 3 healthy
curl http://127.0.0.1:8000/healthz  # {"ok":true}
open http://localhost:3000  # Grafana admin / $GRAFANA_ADMIN_PASSWORD
open http://localhost:8000/mcp # MCP endpoint (for opencode.json / claude.json)
```

### Publish a release

Replace `YOUR_DOCKERHUB_USERNAME` with the Docker Hub account that owns the
repository, then publish a versioned tag and `latest`:

```bash
docker login
docker build -t YOUR_DOCKERHUB_USERNAME/tencent-mcp:0.1.0 -t YOUR_DOCKERHUB_USERNAME/tencent-mcp:latest .
docker push YOUR_DOCKERHUB_USERNAME/tencent-mcp:0.1.0
docker push YOUR_DOCKERHUB_USERNAME/tencent-mcp:latest
```

Consumers set `TENCENT_MCP_IMAGE=YOUR_DOCKERHUB_USERNAME/tencent-mcp:latest`
in `.env` before running Compose. Do not publish a customized image containing
credentials or private metadata.

To run the image without Compose:

```bash
docker run --rm --name tencent-mcp \
  -p 127.0.0.1:8000:8000 \
  --env-file .env \
  -v "$(pwd)/config:/app/config:ro" \
  -v "$(pwd)/creds:/app/creds:ro" \
  -v tencent-mcp-logs:/app/logs \
  tencent-mcp:latest
```

This starts the **lightweight default stack**:

| Service      | Endpoint                          | Purpose                                   |
|--------------|-----------------------------------|-------------------------------------------|
| `tencent-mcp`| `http://localhost:8000/mcp`       | **the single unified MCP layer**          |
| `loki`       | `http://localhost:3100`           | log storage (tiny single-binary, gzip)    |
| `grafana`    | `http://localhost:3000`           | dashboards / log + audit queries          |

Logs are persisted to the named docker volume `mcp_audit_logs` (`/app/logs`):
`audit.ndjson` (every API call) and `app.ndjson` (server/request logs).
The same records are pushed to Loki, so you can query them in Grafana without
reading volumes.

The default dashboard is provisioned into the `Tencent MCP` folder. Grafana
uses the named `grafana_data` volume, so dashboards created or edited in the UI
survive `docker compose restart` and `docker compose down`/`up`. The provisioned
default is protected from deletion, while `allowUiUpdates: true` lets operators
save UI changes. Back up custom dashboards with Grafana's export function
before deleting the `grafana_data` volume.

### Sharing the package and dashboards

The `tencent-mcp` image contains the MCP server only. Grafana and Loki are
separate containers. The default dashboard and datasource are distributed with
the Compose package under `docker/grafana/provisioning`; therefore share the
repository files or release archive as well as the image. A user who only runs
the MCP image will not get Grafana automatically.

The default dashboard is reproducible for every user who runs the Compose
package. Dashboards saved in Grafana's UI are instance-specific and remain in
that host's `grafana_data` volume; they are not copied into Docker Hub images.
To move a customized dashboard, use Grafana's **Share -> Export -> Save to file**
and import the JSON into the other Grafana instance. Keep the stable UID
`tencent-mcp-audit` when replacing the default dashboard.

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
responses). `GET /healthz` returns a simple health check.

### Viewing logs in Grafana (prebuilt dashboard)

1. Open `http://localhost:3000` (admin / `change-me`, override via `.env` `GRAFANA_ADMIN_PASSWORD` + `GRAFANA_ADMIN_USER`).
2. Loki datasource `loki` is auto-provisioned (`http://loki:3100`, `isDefault: true`) — no manual setup.
3. Go to **Dashboards > Tencent MCP > Tencent MCP - Operations** (`uid: tencent-mcp-audit`, auto-refreshed every 15s). Use template filters **Service** and **Outcome** at top.
4. Panels:
   - **API calls / Failed calls / Blocked by policy / WeData failures** — `count_over_time` stat counters for the selected range.
   - **Traffic over time** — `sum by(outcome) (count_over_time(...[$__interval]))` — spot spikes of `error` vs `blocked`.
   - **Traffic by service** — `topk(10, sum by(service) ...)` — which Tencent service is hottest.
   - **Recent audit entries** — `{job="tencent-mcp-audit"} | json` — every `call_tencent_api`/`run_dlc_sql`/`run_wedata_workflow` with redacted params, `decision_reason`, `duration_ms`, `level`.
   - **WeData failures** — `{job="tencent-mcp-audit", service="wedata", outcome="error"} | json` — RCA `verdict/category` + `log_excerpt` tail.
   - **Application errors** — `{job="tencent-mcp", level="error"} | json` — server/http errors.
5. **Explore (LogQL)** — same Loki datasource:
   ```logql
   {job="tencent-mcp-audit"} | json | service="dlc" and outcome="error"
   {job="tencent-mcp-audit"} |= "workflow_execution_id=exec-123"
   {job="tencent-mcp"} | json | level="error"
   {job="tencent-mcp-audit", outcome="blocked"} | json | line_format "{{.source.decision_reason}}"
   ```
   All audit records are also on volume `mcp_audit_logs` (`/app/logs/audit.ndjson` + `app.ndjson`) as Loki source-of-truth fallback: `docker volume inspect mcp_audit_logs` or `docker compose exec tencent-mcp cat /app/logs/audit.ndjson`.

### ELK alternative

ELK is heavy (multi-GB images, several GB of RAM). If you still want it:

```bash
docker compose -f docker-compose.elk.yml up -d --build
# Kibana: http://localhost:5601
# indexes: tencent-mcp-audit (audit), mcp-logs-* (app logs via Logstash)
```

The ELK file also uses `TENCENT_MCP_IMAGE`; remove `--build` when using a
published image.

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
credentials or tokens in this file; use environment variables or `creds/credentials.json`.

### Configuration volumes

The `./config:/app/config:ro` bind mount is the user-editable configuration
surface. Edit `config/metadata.md` without rebuilding the image. The same
volume can hold additional non-secret config files used by future releases.
Environment settings remain in `.env`; credentials belong in `.env` or the
separate read-only `./creds` mount. Grafana provisioning files are also mounted
from `./docker/grafana/provisioning`, so dashboard changes do not require an MCP
image rebuild.

## Injecting short-lived credentials

Tencent Cloud (like most clouds) often hands out **short-lived STS credentials**.
Three ways to get them into the container:

### Option 1 - environment variables (simplest, needs restart on rotation)

```env
TENCENTCLOUD_SECRET_ID=AKID...
TENCENTCLOUD_SECRET_KEY=...
TENCENTCLOUD_TOKEN=<temporary session token>   # optional
```

Put them in `.env`; rotate by editing `.env` and `docker compose up -d`.

### Option 2 - rotating credential file (recommended, zero restart)

Write your temporary credentials to `creds/credentials.json`:

```json
{
  "secretId": "AKID...",
  "secretKey": "...",
  "token": "<short-lived session token>"
}
```

The container mounts `./creds:/app/creds` and re-reads this file on **every** API
call (cached by file mtime - see `src/sdk.ts`). Rotation strategy:

- Have whatever issues your STS token (a CLI, cron, secret manager, CI job)
  write/overwrite `creds/credentials.json` on the host whenever it changes.
- The server picks up the new file on the next call - **no restart needed**.
- Verify with a tool call: `get_caller_identity` should reflect the newest token.

### Option 3 - tccli OAuth (server refreshes the token itself)

Run a one-time login on the host, then mount the tccli directory:

```bash
tccli configure   # choose OAuth login -> produces ~/.tccli/default.credential with a refresh token
```

Uncomment in `docker-compose.yml`:

```yaml
volumes:
  - ${HOME}/.tccli:/home/tencentmcp/.tccli
```

The server reads `~/.tccli/default.credential`, and if the session token is
expiring it calls tccli's OAuth endpoints to refresh it and writes the refreshed
file back (needs the bind mount to be writable). See `src/sdk.ts`
(`loadTcCliCredentialsRefreshed`).

Precedence when more than one is present:
**env vars > credential file > tccli OAuth**.

## Safety policy

The policy is deny-by-default. Each `call_tencent_api` request is classified:

1. Action starts with a **readonly prefix** -> allowed (readonly).
   Defaults: `Describe`, `Get`, `List`, `Query`, `InquiryPrice`, `Check`,
   `Preview`, `Count`, `Search`, `Statistic`, `Export`, `Download`.
2. Action is an **allowlisted mutation** (e.g. engine startup or a WeData
   workflow run) -> allowed.
3. Action starts with a **dangerous prefix** -> blocked.
   Defaults: `Delete`, `Destroy`, `Terminate`, `Drop`, `Remove`, `Release`,
   `Reset`, `Purge`, `Stop`, `Kill`, `Cancel`, `Modify`, `Renew`, `Recover`, `Restart`.
4. Anything else -> blocked (deny-by-default).

Default allowlisted mutations (engine startup for DLC/EMR/TKE, DLC SQL
submits, WeData workflow runs):

```
dlc:StartRayCluster, dlc:StartLab, dlc:SwitchDataEngine, dlc:CreateTask,
dlc:CreateTasks, dlc:CreateSparkSessionBatchSQL, wedata:CreateTriggerWorkflowRun,
emr:StartJobs, emr:StartSparkSubmitTask, emr:RunJobFlow,
tke:StartKubeedgeGateway, tke:StartService
```

Override via environment variables (comma-separated):

```bash
export TENCENT_MCP_READONLY_PREFIXES="Describe,Get,List,Query,InquiryPrice,Check,Preview,Count,Search"
export TENCENT_MCP_DENY_PREFIXES="Delete,Destroy,Terminate,Drop,Remove,Release,Reset,Purge,Stop,Kill,Cancel"
export TENCENT_MCP_ALLOW_MUTATIONS="dlc:StartRayCluster,emr:StartJobs,my:AllowlistedAction,custom:PutObject"
```

To enable a mutation not in the list, add `<service>:<Action>` to
`TENCENT_MCP_ALLOW_MUTATIONS`. Destructive actions are never enabled by prefix alone.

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

Loki (lightweight, used by `docker-compose.yml`):

```bash
export TENCENT_MCP_LOKI_ENDPOINT="http://loki:3100"
export TENCENT_MCP_LOKI_TENANT=""          # optional tenant id
```

Elasticsearch (used by `docker-compose.elk.yml`):

```bash
export TENCENT_MCP_ES_ENDPOINT="https://your-es:9200"   # required to enable ES
export TENCENT_MCP_ES_INDEX="tencent-mcp-audit"
export TENCENT_MCP_ES_API_KEY="base64key"
# or
export TENCENT_MCP_ES_USER="elastic"
export TENCENT_MCP_ES_PASSWORD="changeme"
```

Logstash (used by `docker-compose.elk.yml`) accepts JSON-lines over TCP 5000:

```bash
export TENCENT_MCP_LOGSTASH_HOST="logstash"
export TENCENT_MCP_LOGSTASH_PORT="5000"
```

## Environment variables

| Variable                                | Default            | Purpose                                  |
|-----------------------------------------|--------------------|------------------------------------------|
| `TENCENTCLOUD_SECRET_ID` / `_KEY` / `_TOKEN` | -              | Tencent Cloud credentials                |
| `TENCENTCLOUD_REGION`                   | `ap-singapore`     | Default region (all Tencent APIs incl. DLC/WeData) |
| `TENCENT_MCP_CRED_FILE`                 | -                  | Rotating credential JSON file (re-read live; see above) |
| `TENCENT_MCP_HTTP_PORT`                 | unset → stdio      | If set (or `MCP_TRANSPORT=http`), run HTTP|
| `TENCENT_MCP_HTTP_HOST`                 | `0.0.0.0`          | HTTP bind host                           |
| `TENCENT_MCP_HTTP_PATH`                 | `/mcp`             | MCP endpoint path                        |
| `TENCENT_MCP_SESSION_IDLE_TIMEOUT_MS`   | `1800000`          | Idle session cleanup                     |
| `TENCENT_MCP_AUDIT_FILE`                | -                  | JSONL audit file                         |
| `TENCENT_MCP_LOG_FILE`                  | -                  | JSONL app log file                       |
| `TENCENT_MCP_LOKI_ENDPOINT` / `_TENANT` | -                  | Loki push endpoint                       |
| `TENCENT_MCP_ES_ENDPOINT` / `_INDEX` / `_API_KEY` / `_USER` / `_PASSWORD` | - | Elasticsearch sink        |
| `TENCENT_MCP_LOGSTASH_HOST` / `_PORT`   | -                  | Logstash TCP sink                        |
| `TENCENT_MCP_READONLY_PREFIXES` / `_DENY_PREFIXES` / `_ALLOW_MUTATIONS` | defaults | Safety policy overrides |

## Requirements

- Node.js 18+ (local) or Docker (containerized)
- Tencent Cloud API credentials

## Running locally (no Docker)

```bash
npm install
npm run build

export TENCENTCLOUD_SECRET_ID="your-secret-id"
export TENCENTCLOUD_SECRET_KEY="your-secret-key"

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

- Credentials are read from environment variables only. Never hardcode secrets.
- A deny-by-default safety policy blocks destructive/mutating actions unless
  explicitly allowlisted.
- Every call is audited to file, Loki/Elasticsearch, and console with secrets
  redacted.
- The container runs as a non-root user and logs are kept on a docker volume.

## Test

```bash
npm test
```