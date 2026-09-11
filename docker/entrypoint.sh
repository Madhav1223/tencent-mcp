#!/bin/sh
set -eu
mkdir -p /loki/chunks /loki/rules /loki/compactor /var/lib/grafana /var/lib/grafana/plugins /var/log/grafana /var/log/loki /app/logs
if ! grep -q "loki" /etc/hosts 2>/dev/null; then
  echo "127.0.0.1 loki" >> /etc/hosts
fi
chown -R 472:472 /var/lib/grafana 2>/dev/null || true
chown -R 472:472 /var/log/grafana 2>/dev/null || true

/usr/bin/loki -config.file=/etc/loki/loki-config.yaml > /var/log/loki/loki.log 2>&1 &
LOKI_PID=$!

GF_SERVER_HTTP_PORT=${GF_SERVER_HTTP_PORT:-5000} \
GF_SERVER_DOMAIN=${GF_SERVER_DOMAIN:-localhost} \
GF_PATHS_DATA=/var/lib/grafana \
GF_PATHS_LOGS=/var/log/grafana \
GF_PATHS_PLUGINS=/var/lib/grafana/plugins \
GF_PATHS_PROVISIONING=/etc/grafana/provisioning \
GF_SECURITY_ADMIN_USER=${GRAFANA_ADMIN_USER:-${GF_SECURITY_ADMIN_USER:-admin}} \
GF_SECURITY_ADMIN_PASSWORD=${GRAFANA_ADMIN_PASSWORD:-${GF_SECURITY_ADMIN_PASSWORD:-change-me}} \
GF_USERS_ALLOW_SIGN_UP=false \
/usr/share/grafana/bin/grafana server \
  --homepath=/usr/share/grafana \
  --config=/etc/grafana/grafana.ini \
  --packaging=docker \
  cfg:default.paths.data=/var/lib/grafana \
  cfg:default.paths.logs=/var/log/grafana \
  cfg:default.paths.plugins=/var/lib/grafana/plugins \
  cfg:default.paths.provisioning=/etc/grafana/provisioning > /var/log/grafana/grafana.log 2>&1 &
GRAFANA_PID=$!

_term() {
  echo "[entrypoint] SIGTERM received, shutting down"
  kill -TERM "$LOKI_PID" "$GRAFANA_PID" 2>/dev/null || true
  wait "$LOKI_PID" 2>/dev/null || true
  wait "$GRAFANA_PID" 2>/dev/null || true
  if [ -n "${MCP_PID:-}" ]; then
    kill -TERM "$MCP_PID" 2>/dev/null || true
    wait "$MCP_PID" 2>/dev/null || true
  fi
  exit 0
}
trap _term TERM INT

sleep 2

node dist/index.js &
MCP_PID=$!
wait "$MCP_PID"
