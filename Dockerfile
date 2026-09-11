# ---- build stage ------------------------------------------------------------
FROM node:20.19.5-alpine3.22 AS build
WORKDIR /app

RUN apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/* \
 && npm install -g npm@11.6.2 \
 && npm cache clean --force

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
 && npm prune --omit=dev

# ---- runtime stage ----------------------------------------------------------
FROM node:20.19.5-alpine3.22
ENV NODE_ENV=production

LABEL org.opencontainers.image.title="Tencent MCP Server" \
  org.opencontainers.image.description="Tencent Cloud MCP server with safety policy and WeData/DLC tools" \
  org.opencontainers.image.version="0.1.0" \
  org.opencontainers.image.licenses="MIT" \
  org.opencontainers.image.source="https://github.com/anomalyco/opencode" \
  org.opencontainers.image.base.name="node:20.19.5-alpine3.22"

RUN apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/* \
 && npm install -g npm@11.6.2 \
 && npm cache clean --force \
 && addgroup -S tencentmcp && adduser -S tencentmcp -G tencentmcp \
 && mkdir -p /app/logs /tmp \
 && chown -R tencentmcp:tencentmcp /app \
 && chmod 1777 /tmp

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force \
 && chown -R tencentmcp:tencentmcp /app

COPY --from=build /app/dist ./dist
RUN chown -R tencentmcp:tencentmcp /app

USER tencentmcp

ENV TMPDIR=/tmp \
    TENCENT_MCP_HTTP_PORT=8000 \
    TENCENT_MCP_HTTP_HOST=0.0.0.0 \
    TENCENT_MCP_HTTP_PATH=/mcp \
    TENCENT_MCP_AUDIT_FILE=/app/logs/audit.ndjson \
    TENCENT_MCP_LOG_FILE=/app/logs/app.ndjson \
    TENCENT_MCP_METADATA_FILE=/app/config/metadata.md

EXPOSE 8000
STOPSIGNAL SIGTERM

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.TENCENT_MCP_HTTP_PORT||8000)+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
