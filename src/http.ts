import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getLogger } from "./log.js";

export interface HttpServerOptions {
  port: number;
  host: string;
  basePath: string;
  idleTimeoutMs: number;
  createCore: () => Server;
}

interface Session {
  server: Server;
  transport: StreamableHTTPServerTransport;
  lastActive: number;
  createdAt: number;
}

/**
 * Single unified MCP layer: one localhost port, one base path, that any MCP
 * client can connect to over Streamable HTTP (SSE + JSON). Sessions are
 * tracked in-memory and cleaned up when idle or when the client sends DELETE.
 */
export function startHttpServer(options: HttpServerOptions): Promise<{ close: () => Promise<void> }> {
  const { port, host, basePath, idleTimeoutMs, createCore } = options;
  const logger = getLogger();

  const sessions = new Map<string, Session>();
  const pending = new Set<Session>();

  async function newSession(): Promise<Session> {
    let pair: Session | undefined;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (id: string) => {
        if (pair) {
          pair.lastActive = Date.now();
          sessions.set(id, pair);
          logger.info("mcp session initialized", {
            mcp: { session_id: id, active_sessions: sessions.size },
          });
        }
      },
      onsessionclosed: (id: string) => {
        sessions.delete(id);
        logger.info("mcp session closed", {
          mcp: { session_id: id, active_sessions: sessions.size },
        });
      },
    });
    const server = createCore();
    pair = { server, transport, lastActive: Date.now(), createdAt: Date.now() };
    try {
      await server.connect(transport);
    } catch (err) {
      logger.error("failed to connect mcp server to transport", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return pair;
  }

  function sweep(): void {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now - session.lastActive > idleTimeoutMs) {
        logger.warn("closing idle mcp session", {
          mcp: { session_id: id, idle_ms: now - session.lastActive },
        });
        sessions.delete(id);
        session.transport.close().catch(() => undefined);
      }
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? "/").split("?")[0];
    const method = req.method ?? "GET";

    if (method === "GET" && path === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          service: "tencent-mcp",
          version: "0.1.0",
          time: new Date().toISOString(),
        }),
      );
      return;
    }

    if (path !== basePath) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not_found", path }));
      return;
    }

    if (method === "GET" || method === "POST" || method === "DELETE") {
      const sessionId = String(req.headers["mcp-session-id"] ?? "");
      const session = sessions.get(sessionId);
      if (session) {
        session.lastActive = Date.now();
        await handleWith(session, req, res, sessionId);
        return;
      }
      if (method === "POST") {
        // First request for a session: the transport decides whether it is a
        // valid initialization or an error (it sets up the session id when the
        // initialize JSON-RPC request arrives).
        const created = await newSession();
        pending.add(created);
        res.on("close", () => pending.delete(created));
        await handleWith(created, req, res, "");
        return;
      }
      // GET (SSE) and DELETE always require an existing session.
      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
        }),
      );
      return;
    }

    // OPTIONS or anything else
    if (method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
        "access-control-allow-headers": "content-type, mcp-session-id, accept, mcp-protocol-version",
      });
      res.end();
      return;
    }

    res.writeHead(405, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "method_not_allowed", method }));
  }

  async function handleWith(
    session: Session,
    req: IncomingMessage,
    res: ServerResponse,
    sessionId: string,
  ): Promise<void> {
    const started = Date.now();
    try {
      await session.transport.handleRequest(req, res);
      logger.debug("mcp http request handled", {
        mcp: {
          session_id: sessionId || undefined,
          method: req.method,
          path: req.url,
          duration_ms: Date.now() - started,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error("mcp http request failed", {
        mcp: {
          session_id: sessionId || undefined,
          method: req.method,
          path: req.url,
          duration_ms: Date.now() - started,
        },
        error: message,
      });
      if (!res.writableEnded) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message } }));
      }
    }
  }

  const server = createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error("mcp http router failed", { error: message });
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
      }
      if (!res.writableEnded) res.end(JSON.stringify({ error: message }));
    }
  });

  const interval = setInterval(sweep, 60_000);
  interval.unref();

  const started = new Date();
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      logger.info("tencent-mcp http server listening", {
        mcp: {
          host,
          port,
          base_path: basePath,
          endpoint: `http://localhost:${port}${basePath}`,
        },
      });
      resolve({
        close: async () => {
          clearInterval(interval);
          for (const session of [...sessions.values(), ...pending]) {
            await session.transport.close().catch(() => undefined);
          }
          await new Promise<void>((done) => server.close(() => done()));
        },
      });
    });
    void started;
  });
}