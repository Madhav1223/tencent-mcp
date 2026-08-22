# Credential file injection (mount point)

The tencent-mcp container looks for a rotating credential file here by default:

  creds/credentials.json

Format (Tencent Cloud STS / temporary credentials):

```json
{
  "secretId": "AKIDxxxx",
  "secretKey": "xxxxxxxx",
  "token": "short-lived-session-token"
}
```

This file is re-read by the server on every API call (cached by file mtime), so
you can rotate the token anytime without restarting the container. Put whatever
writes this file on the host (a cron/CLI/secret manager), or drop a fresh file
in manually.

Verify it works with: `run_wedata_workflow` / `get_caller_identity` / any
`call_tencent_api` - the latest token is picked up live.

Alternatives (see README "Injecting short-lived credentials"):

 1. Environment variables   - TENCENTCLOUD_SECRET_ID/_KEY/_TOKEN (.env), needs a
                              `docker compose up -d` restart on rotation.
 2. This credential file     - live rotation, no restart (recommended).
 3. tccli OAuth file         - run `tccli configure` on the host once, then mount
                              your ~/.tccli into the container; the server
                              refreshes the session token itself (mount read-write).
                              e.g. add to docker-compose.yml:
                                 volumes:
                                   - ${HOME}/.tccli:/home/tencentmcp/.tccli

Never commit an actual secret here. This directory is git-ignored.
