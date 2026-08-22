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
- **`run_dlc_sql`** - run SQL on Tencent DLC (Data Lake Compute). Read-only
  statements (`SELECT`, `SHOW`, `DESCRIBE`/`DESC`, `EXPLAIN`, `USE`, `LIST`) run
  automatically and return result rows. Non-readonly statements
  (`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `DROP`, `ALTER`, `CREATE`, `MERGE`,
  `GRANT`, and other DDL/DML/DCL) require an explicit `confirm: true` flag.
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

## Quick start (Docker)

Requires Docker with the Compose plugin. All you need is a `.env` file with your
Tencent Cloud credentials (copy `.env.example` and fill it in).

```bash
cp .env.example .env      # set TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY
docker compose up -d --build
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

### Viewing logs in Grafana

1. Open `http://localhost:3000` (admin / `change-me`, override with `GRAFANA_ADMIN_PASSWORD`).
2. The Loki datasource is auto-provisioned.
3. Explore: label filters like `{job="tencent-mcp-audit"}`, `{job="tencent-mcp"}`
   with `level="error"`, or search for a specific failed `workflow_execution_id`.

### ELK alternative

ELK is heavy (multi-GB images, several GB of RAM). If you still want it:

```bash
docker compose -f docker-compose.elk.yml up -d --build
# Kibana: http://localhost:5601
# indexes: tencent-mcp-audit (audit), mcp-logs-* (app logs via Logstash)
```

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
- **Dangerous / mutating** (require `confirm: true`): `INSERT`, `UPDATE`,
  `DELETE`, `TRUNCATE`, `DROP`, `ALTER`, `CREATE`, `REPLACE`, `MERGE`, `GRANT`,
  `REVOKE`, `VACUUM`, `OPTIMIZE`, `MSCK`, `REPAIR`, `LOAD`, `EXPORT`, `IMPORT`,
  `CALL`, and any unknown statement type.

If a mutating statement is submitted without confirmation, the tool returns a
`confirmation_required` response. Re-invoke it with `confirm: true` to proceed
explicitly. Confirmed mutations and their SQL are audited.

```json
{
  "tool": "run_dlc_sql",
  "sql": "DROP TABLE IF EXISTS staging_tmp",
  "data_engine_name": "makro-bic-standard-dlc-01",
  "confirm": true
}
```

The same guard applies when submitting SQL through `call_tencent_api` using the
allowlisted `dlc:CreateTask` / `dlc:CreateTasks` / `dlc:CreateSparkSessionBatchSQL`
actions: dangerous SQL is rejected unless a `confirm` flag is passed.

Note: DLC validates the task type against the engine -
`SparkSQLTask` for Spark engines, `SQLTask` for Presto engines. The tool resolves
the engine automatically and chooses the correct type.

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