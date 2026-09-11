# Credential file — ONLY supported auth method

This MCP server authenticates **only** via a mounted JSON file. Env vars (`TENCENTCLOUD_SECRET_ID/_KEY/_TOKEN`) and `~/.tccli` are **disabled**.

## Location

`TENCENT_MCP_CRED_FILE=/app/creds/credentials.json` (host: `creds/credentials.json`, mounted `ro`)

## Format

```json
{
  "secretId": "AKIDxxxx",
  "secretKey": "xxxxxxxx",
  "token": "short-lived STS token — optional, omit for long-lived keys"
}
```

Keys are case-insensitive: `secretId`/`SecretId`, `token`/`Token`/`SessionToken`/`securityToken` all work.

## Rotation (zero restart)

The file is re-read **every API call** (cached by `mtime`). Overwrite it atomically:

```bash
cat > creds/credentials.json <<'JSON'
{"secretId":"AKID...","secretKey":"...","token":"..."}
JSON
chmod 600 creds/credentials.json
```

Verify: `call get_caller_identity` via the MCP tool — new `SecretId` appears immediately. No `docker compose restart`.

## Errors

* `Missing Tencent Cloud credentials ... creds/credentials.json` → file absent, not valid JSON, or missing `secretId`/`secretKey`.

Never commit `creds/credentials.json` — it is `.gitignored` / `.dockerignore`'d.
