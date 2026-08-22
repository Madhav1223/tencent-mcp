# ---- build stage ------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- runtime stage ----------------------------------------------------------
FROM node:20-alpine
ENV NODE_ENV=production

RUN addgroup -S tencentmcp && adduser -S tencentmcp -G tencentmcp

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# Writable log/audit directory (named volumes inherit this ownership on first mount)
RUN mkdir -p /app/logs && chown -R tencentmcp:tencentmcp /app

USER tencentmcp

ENV TENCENT_MCP_HTTP_PORT=8000 \
    TENCENT_MCP_HTTP_HOST=0.0.0.0 \
    TENCENT_MCP_HTTP_PATH=/mcp \
    TENCENT_MCP_AUDIT_FILE=/app/logs/audit.ndjson \
    TENCENT_MCP_LOG_FILE=/app/logs/app.ndjson

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.TENCENT_MCP_HTTP_PORT||8000)+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]