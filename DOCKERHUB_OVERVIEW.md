# Tencent MCP — Unified Tencent Cloud Gateway (Single Image)

**`mppnp/tencent-mcp:0.1.1` / `latest`** — one container, **256 Tencent Cloud services** (COS, CVM, TKE, CLS, CAM, STS, DLC, WeData, EMR, TKE, …) via `tencentcloud-sdk-nodejs` + `cos-nodejs-sdk-v5` as MCP tools. `linux/amd64` · `node:20-alpine` · `tencentmcp:1000` non-root · `MIT` · `1.17GB` → `~220MB slim` available.

> **Single-image:** `MCP :8000` + `Grafana :5000` + `Loki :3100` (internal, not host-exposed) with pre-provisioned dashboards — no separate `grafana/loki` compose needed.

---

## Pull & Run (30s)

```bash
docker pull mppnp/tencent-mcp:0.1.1  # or :latest (=0.1.1 distinct from 0.1.0)
git clone https://github.com/Madhav1223/tencent-mcp.git && cd tencent-mcp
cp .env.example .env        # set TENCENT_MCP_APPROVAL_USER/PASSWORD + GRAFANA_ADMIN_PASSWORD
# credentials ONLY via file (env vars disabled):
echo '{"secretId":"AKID...","secretKey":"...","token":"..."}' > creds/credentials.json && chmod 600 creds/credentials.json
# project defaults (no secrets):
vi config/metadata.md       # region, wedata project/workflow, dlc engine/database
docker compose up -d        # healthz && loki/ready && grafana → healthy (~60s)
curl http://127.0.0.1:8000/                # endpoint index
curl http://127.0.0.1:8000/healthz         # {"ok":true}
curl http://127.0.0.1:8000/sts             # STS caller identity (also /health/sts, /healthz?sts=1)
curl http://127.0.0.1:8000/mcp/readme      # agent cold-start briefing
open http://localhost:5000                # Grafana admin / $GRAFANA_ADMIN_PASSWORD
```

**Without compose:**
```bash
docker run --rm -p 127.0.0.1:8000:8000 -p 127.0.0.1:5000:5000 --env-file .env \
  -v "$(pwd)/config:/app/config:ro" -v "$(pwd)/creds:/app/creds:ro" \
  -v tencent_mcp_logs:/app/logs -v tencent_mcp_skills:/app/skills \
  --tmpfs /tmp:mode=1777,size=256m mppnp/tencent-mcp:0.1.1
```

| Port | Endpoint | Purpose |
|---|---|---|
| `8000` | `http://localhost:8000/` | Index of all endpoints |
| `8000` | `http://localhost:8000/mcp` | MCP Streamable HTTP (`mcp-session-id`) |
| `8000` | `http://localhost:8000/mcp/readme` | Agent readme (markdown/JSON) |
| `8000` | `http://localhost:8000/healthz` | Health (`ok, version, time`) + `?sts=1` adds STS |
| `8000` | `http://localhost:8000/sts` | STS `GetCallerIdentity` (also `/health/sts`) |
| `8000` | `http://localhost:8000/approvals/:id` | Human approval for dangerous SQL (Basic auth) |
| `5000` | `http://localhost:5000` | Grafana (dashboards baked in) |
| `3100` | `http://localhost:3100` **internal** (`127.0.0.1 loki`) | Loki (not host-exposed) |

---

## MCP Clients

**OpenCode** (`opencode.json`): `{"mcp":{"tencent-mcp":{"type":"remote","url":"http://localhost:8000/mcp"}}}`
**Claude Code** (`~/.claude.json`): `{"mcpServers":{"tencent-mcp":{"type":"http","url":"http://localhost:8000/mcp"}}}`

Tools: `list_tencent_services`, `list_service_actions`, `call_tencent_api`, `get_caller_identity`, `get_audit_policy`, `get_metadata_context`, `run_dlc_sql`, `run_wedata_workflow`, `save_knowledge`, `list_knowledge`, `promote_knowledge`

Health: `GET /` → all endpoints brief (JSON or `text/html`), `GET /healthz`, `GET /sts` — all logged.

---

## Credentials — file ONLY (host-editable)

**Only `creds/credentials.json`** (`TENCENT_MCP_CRED_FILE=/app/creds/credentials.json`, `ro`, re-read by `mtime`, `chmod 600`, `.gitignored`). Env `TENCENTCLOUD_SECRET_ID` disabled.

```json
{"secretId":"AKID...","secretKey":"...","token":"..."}
```

Rotate atomically — no restart, `get_caller_identity` reflects immediately. Container runs as `tencentmcp:1000` (matches host `1000`) + `chmod a+rw` loop so `vi` on host works even for files created via `save_knowledge`.

---

## Safety — deny-by-default, every request logged & policy-checked

Only `Describe/Get/List/Head/Query/...` + allowlisted `dlc:CreateTasks`, `wedata:CreateTriggerWorkflowRun`, `emr:StartJobs` pass. `Delete/Drop/Terminate/...` blocked (`TENCENT_MCP_ALLOW_MUTATIONS` to allow per-service).

Dangerous SQL (`INSERT/UPDATE/DELETE/DROP/ALTER/CREATE...`) is blocked — `SHOW CREATE TABLE` is **safe** (display-only). Requires `POST /approvals/:id {"approve":true}` with `TENCENT_MCP_APPROVAL_USER/PASSWORD`.

Every `MCP tool` + `HTTP` + `Tencent API` is `checkedCall` → `SafetyPolicy` → structured log → audit (`/app/logs/audit.ndjson` → Loki `job=tencent-mcp-audit`, secrets `[REDACTED]`).

---

## Knowledge Base — MCP manages itself

MCP persists lessons without host mount:

- `save_knowledge {title,content,status=refined|unrefined}` → `/app/skills/refined|unrefined/*.md` (`tencent_mcp_skills` volume, host-editable via `1000` + `664`)
- `list_knowledge`, `promote_knowledge` (unrefined → refined after validation)
- Auto-discovered in `GET /mcp/readme` alongside `config/skills/` (ro, single mount) + `skills/` (repo)

---

## Observability — Prebuilt Grafana

Every call → Loki `3100` internal (entrypoint waits for `ready`). Dashboards `Tencent MCP - Operations` (`tencent-mcp-audit`) + `Report` auto-provisioned (`http://loki:3100` via `127.0.0.1 loki`).

Explore: `{job="tencent-mcp-audit"}|json|service="wedata" outcome="error"` — volumes `/app/logs` fallback.

---

## Config

`config/metadata.md` — JSON-in-Markdown region/wedata/dlc defaults, hot-reloaded. `.env` for non-secret overrides, `TENCENT_MCP_KNOWLEDGE_DIR=/app/skills`.

Full env: `README.md` + `.env.example`. Image: `org.opencontainers.image.version=0.1.1`, `MIT`.

---

## Links

- **GitHub:** `https://github.com/Madhav1223/tencent-mcp`
- **Compose:** `docker-compose.yml` (MCP `8000` + Grafana `5000`, Loki internal)
- **Tags:** `0.1.1` (current, `c750a1dc`, distinct from `0.1.0 9615bea`), `latest` → `0.1.1`
- **Issues:** GitHub Issues
