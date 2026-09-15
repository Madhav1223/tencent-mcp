# Tencent MCP Server

Unified **Model Context Protocol (MCP)** server for Tencent Cloud — one container, every Tencent Cloud SDK service (256 services: COS, CVM, TKE, CLS, CAM, STS, DLC, WeData, EMR, etc.) plus safe SQL + workflow RCA + audit.

**Image:** `mppnp/tencent-mcp` — `0.1.0` / `latest` · `linux/amd64` · Node 20.19.5-alpine3.22 · non-root · MIT

---

## Pull & Run (30s)

```bash
docker pull mppnp/tencent-mcp:latest
# or with compose (includes Loki + Grafana prebuilt dashboard):
git clone https://github.com/YOUR_ORG/tencent-mcp.git && cd tencent-mcp
cp .env.example .env        # fill Tencent Cloud creds
# edit config/metadata.md   # project defaults (no secrets)
docker compose pull
docker compose up -d        # pin version with TENCENT_MCP_IMAGE=mppnp/tencent-mcp:0.1.0
curl http://127.0.0.1:8000/healthz
open http://localhost:5000  # Grafana admin / $GRAFANA_ADMIN_PASSWORD
```

Compose stack (single image):

| Service | Endpoint | Purpose |
|---|---|---|
| `tencent-mcp` | `http://localhost:8000/mcp` | Unified MCP (Streamable HTTP) |
| `grafana` | `http://localhost:5000` | Dashboards (baked in) |
| `loki` | `http://localhost:3100` (internal, via `127.0.0.1 loki`) | Log storage (inside same container) |

Without compose:
```bash
docker run --rm -p 127.0.0.1:8000:8000 --env-file .env \
  -v "$(pwd)/config:/app/config:ro" -v "$(pwd)/creds:/app/creds:ro" \
  --tmpfs /tmp:mode=1777,size=256m mppnp/tencent-mcp:latest  # or :0.1.0 to pin
```

---

## MCP Client

**OpenCode** (`opencode.json`):
```json
"mcp": { "tencent-mcp": { "type": "remote", "url": "http://localhost:8000/mcp" } }
```

**Claude Code** (`~/.claude.json`):
```json
"mcpServers": { "tencent-mcp": { "type": "http", "url": "http://localhost:8000/mcp" } }
```

Tools: `list_tencent_services`, `list_service_actions`, `call_tencent_api`, `get_caller_identity`, `get_audit_policy`, `get_metadata_context`, `run_dlc_sql`, `run_wedata_workflow`

---

## Credentials — file ONLY (env vars disabled)

**Auth ONLY via `creds/credentials.json`** (`TENCENT_MCP_CRED_FILE=/app/creds/credentials.json`, mounted `ro`, re-read every call by `mtime`, `chmod 600`). No env vars, no `~/.tccli`.

```json
{"secretId":"AKID...","secretKey":"...","token":"..."}
```

Create/rotate: `echo '{"secretId":"AKID...","secretKey":"..."}' > creds/credentials.json` → live reload, verify via `get_caller_identity`. See `creds/README.md` + `docs/POLICY_AND_PERMISSIONS.md` for permission scope.

---

## Safety & Approval

Deny-by-default. Only `Describe/Get/List/Query/...` and allowlisted mutations (`dlc:CreateTasks`, `wedata:CreateTriggerWorkflowRun`, `emr:StartJobs`, etc.) pass. Dangerous prefixes (`Delete/Drop/Terminate/...`) blocked. Override via `TENCENT_MCP_ALLOW_MUTATIONS`, `READONLY_PREFIXES`, `DENY_PREFIXES`.

Dangerous SQL (`INSERT/UPDATE/DELETE/DROP/ALTER/CREATE...`) requires human approval (`TENCENT_MCP_APPROVAL_USER/PASSWORD`):
```bash
curl -u $USER:$PASS http://localhost:8000/approvals/$ID
curl -u $USER:$PASS -d '{"approve":true}' http://localhost:8000/approvals/$ID
```

---

## Observability — Prebuilt Grafana Dashboard

Every call audited (secrets redacted) and pushed to Loki + stdout — no host log folder, temp in `/tmp` tmpfs auto-cleaned.

Dashboard **`Tencent MCP - Operations`** (`uid:tencent-mcp-audit`, 15s refresh) auto-provisioned at `http://localhost:5000` (Tencent MCP folder):

- API calls / Failed / Blocked / WeData failures counters
- Traffic over time (by outcome), Top 10 services
- Recent audit entries (`{job="tencent-mcp-audit"}|json`), WeData failures, App errors

Explore LogQL:
```
{job="tencent-mcp-audit"}|json|service="wedata" and outcome="error"
{job="tencent-mcp-audit"}|= "workflow_execution_id=exec-123"
{job="tencent-mcp",level="error"}|json
```

---

## Config

`config/metadata.md` — stable non-secret defaults (region, WeData project/workflow, DLC engine/database) auto-reloaded by mtime. Env overrides file.

Full env list: see GitHub `README.md` + `.env.example`. Image meta: `org.opencontainers.image.version=0.1.0`, `licenses=MIT`.

---

## Compose file

Single-image `docker-compose.yml` (MCP 8000 + Grafana 5000, Loki internal):

```yaml
name: tencent-mcp-single
services:
  tencent-mcp:
    image: "${TENCENT_MCP_IMAGE:-tencent-mcp:latest}"
    build: { context: ., dockerfile: Dockerfile }
    container_name: tencent-mcp
    restart: unless-stopped
    ports: ["127.0.0.1:8000:8000", "127.0.0.1:5000:5000"]
    environment:
      TENCENT_MCP_HTTP_PORT: "8000"
      TENCENT_MCP_HTTP_HOST: "0.0.0.0"
      TENCENT_MCP_HTTP_PATH: "/mcp"
      TENCENT_MCP_LOKI_ENDPOINT: "http://localhost:3100"
      TENCENT_MCP_AUDIT_FILE: "/app/logs/audit.ndjson"
      TENCENT_MCP_LOG_FILE: "/app/logs/app.ndjson"
      TENCENT_MCP_CRED_FILE: "/app/creds/credentials.json"
      TENCENT_MCP_APPROVAL_USER: "${TENCENT_MCP_APPROVAL_USER:-kali}"
      TENCENT_MCP_APPROVAL_PASSWORD: "${TENCENT_MCP_APPROVAL_PASSWORD:-kali}"
      TENCENTCLOUD_REGION: "${TENCENTCLOUD_REGION:-ap-singapore}"
    volumes:
      - ./creds:/app/creds:ro
      - ./config:/app/config:ro
      - tencent_mcp_data:/var/lib/grafana
      - tencent_mcp_loki:/loki
      - tencent_mcp_logs:/app/logs
volumes: { tencent_mcp_data: {}, tencent_mcp_loki: {}, tencent_mcp_logs: {} }
```

---

## Links

- GitHub: `https://github.com/YOUR_ORG/tencent-mcp` (compose + provisioning)
- Docs: `README.md` in repo (WeData RCA, DLC SQL, COS, security)
- Issues: GitHub Issues
