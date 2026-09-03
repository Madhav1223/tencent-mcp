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
open http://localhost:3000  # Grafana admin / $GRAFANA_ADMIN_PASSWORD
```

Compose stack:

| Service | Endpoint | Purpose |
|---|---|---|
| `tencent-mcp` | `http://localhost:8000/mcp` | Unified MCP (Streamable HTTP) |
| `loki` | `http://localhost:3100` | Log storage |
| `grafana` | `http://localhost:3000` | Dashboards |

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

## Credentials (pick ONE, never bake into image)

1. **Env vars** (`.env`, needs restart on rotation):
   `TENCENTCLOUD_SECRET_ID` / `SECRET_KEY` / `TOKEN`, `TENCENTCLOUD_REGION=ap-singapore`

2. **Rotating file** (recommended, zero restart) — `creds/credentials.json`:
   ```json
   {"secretId":"AKID...","secretKey":"...","token":"..."}
   ```
   Mounted `./creds:/app/creds:ro`, re-read every call by mtime.

3. **tccli OAuth** — `~/.tccli/default.credential` mounted `${HOME}/.tccli:/home/tencentmcp/.tccli`, server auto-refreshes token.

Precedence: env > file > tccli. Verify via `get_caller_identity`.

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

Dashboard **`Tencent MCP - Operations`** (`uid:tencent-mcp-audit`, 15s refresh) auto-provisioned at `http://localhost:3000` (Tencent MCP folder):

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

Copy as `compose.yml` (or `docker-compose.yml`) alongside `.env` + `config/` + `creds/` + `docker/`:

```yaml
name: tencent-mcp-stack
services:
  tencent-mcp:
    image: "${TENCENT_MCP_IMAGE:-mppnp/tencent-mcp:latest}"
    pull_policy: missing
    container_name: tencent-mcp
    restart: unless-stopped
    ports: ["127.0.0.1:8000:8000"]
    environment:
      TENCENT_MCP_HTTP_PORT: "8000"
      TENCENT_MCP_HTTP_HOST: "0.0.0.0"
      TENCENT_MCP_HTTP_PATH: "/mcp"
      TENCENT_MCP_LOKI_ENDPOINT: "http://loki:3100"
      TENCENT_MCP_AUDIT_FILE: ""
      TENCENT_MCP_LOG_FILE: ""
      TENCENT_MCP_APPROVAL_USER: "${TENCENT_MCP_APPROVAL_USER:-}"
      TENCENT_MCP_APPROVAL_PASSWORD: "${TENCENT_MCP_APPROVAL_PASSWORD:-}"
      TENCENTCLOUD_SECRET_ID: "${TENCENTCLOUD_SECRET_ID:-}"
      TENCENTCLOUD_SECRET_KEY: "${TENCENTCLOUD_SECRET_KEY:-}"
      TENCENTCLOUD_TOKEN: "${TENCENTCLOUD_TOKEN:-}"
      TENCENTCLOUD_REGION: "${TENCENTCLOUD_REGION:-ap-singapore}"
      TENCENT_MCP_ALLOW_MUTATIONS: "${TENCENT_MCP_ALLOW_MUTATIONS:-}"
      TENCENT_MCP_READONLY_PREFIXES: "${TENCENT_MCP_READONLY_PREFIXES:-}"
      TENCENT_MCP_DENY_PREFIXES: "${TENCENT_MCP_DENY_PREFIXES:-}"
    volumes:
      - ./creds:/app/creds:ro
      - ./config:/app/config:ro
    tmpfs: ["/tmp:mode=1777,size=256m"]
    depends_on: [loki]
    networks: [mcp-net]
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 20s
  loki:
    image: grafana/loki:3.4.2
    container_name: loki
    command: ["-config.file=/etc/loki/loki-config.yaml"]
    volumes:
      - ./docker/loki/loki-config.yaml:/etc/loki/loki-config.yaml:ro
      - loki_data:/loki
    ports: ["127.0.0.1:3100:3100"]
    networks: [mcp-net]
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:3100/ready || exit 1"]
      interval: 15s
      timeout: 5s
      retries: 10
  grafana:
    image: grafana/grafana:11.5.2
    container_name: grafana
    environment:
      GF_SECURITY_ADMIN_USER: "${GRAFANA_ADMIN_USER:-admin}"
      GF_SECURITY_ADMIN_PASSWORD: "${GRAFANA_ADMIN_PASSWORD:-change-me}"
      GF_USERS_ALLOW_SIGN_UP: "false"
    volumes:
      - ./docker/grafana/provisioning:/etc/grafana/provisioning:ro
      - grafana_data:/var/lib/grafana
    ports: ["127.0.0.1:3000:3000"]
    depends_on:
      loki: { condition: service_healthy }
    networks: [mcp-net]
networks: { mcp-net: { driver: bridge } }
volumes: { loki_data: {}, grafana_data: {} }
```

Also available as `docs/compose.yml` in the repo.

---

## Links

- GitHub: `https://github.com/YOUR_ORG/tencent-mcp` (compose + provisioning)
- Docs: `README.md` in repo (WeData RCA, DLC SQL, COS, security)
- Issues: GitHub Issues
