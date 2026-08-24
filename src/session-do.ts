import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  InitializedNotificationSchema,
  ListRootsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { Env } from "./env.d";
import { displayNameFromRoot, projectIdFromRoot } from "./identity";
import { TOOLS, type ToolContext } from "./tools";

interface SessionState {
  id: string;
  roots: { uri: string; name?: string }[];
  headerProjectId: string | null;
  headerProjectRoot: string | null;
  identity?: ToolContext;
  closed: boolean;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id, Authorization, X-Project-Id, X-Project-Root",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, X-Request-Id",
  };
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders())) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Hosts every MCP session for the memory server in one Durable Object.
 *
 * Pinning all requests for a session to a single isolate is what makes MCP
 * roots reliable on the Workers free tier: the SSE stream that delivers
 * server->client requests (roots/list) and the POSTs that answer them always
 * reach the same transport instance. opencode answers roots/list with the
 * current project folder, so project identity is detected automatically -
 * no per-project configuration is required.
 */
export class McpSession extends DurableObject<Env> {
  private sessions = new Map<string, SessionState>();

  async fetch(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const sessionId = request.headers.get("mcp-session-id");
    const existing = sessionId ? this.sessions.get(sessionId) : undefined;

    if (existing) {
      existing.headerProjectId = request.headers.get("x-project-id");
      existing.headerProjectRoot = request.headers.get("x-project-root");
      return withCors(await existing.transport.handleRequest(request));
    }

    if (sessionId) {
      // Session was evicted while the DO hibernated - client must re-initialize.
      return new Response("Session not found", {
        status: 404,
        headers: { ...corsHeaders(), "Mcp-Session-Id": sessionId },
      });
    }

    const id = crypto.randomUUID();
    const state = this.createSession(id);
    state.headerProjectId = request.headers.get("x-project-id");
    state.headerProjectRoot = request.headers.get("x-project-root");
    this.sessions.set(id, state);
    try {
      const response = await state.transport.handleRequest(request);
      if (!response.headers.get("Mcp-Session-Id")) {
        // Initialize failed - do not keep the session around
        state.closed = true;
        this.sessions.delete(id);
      }
      return withCors(response);
    } catch (e) {
      state.closed = true;
      this.sessions.delete(id);
      throw e;
    }
  }

  private createSession(id: string): SessionState {
    const state: SessionState = {
      id,
      roots: [],
      headerProjectId: null,
      headerProjectRoot: null,
      closed: false,
      server: undefined as unknown as McpServer,
      transport: undefined as unknown as WebStandardStreamableHTTPServerTransport,
    };

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => id,
      keepAliveMs: 15000,
    });

    const server = new McpServer({ name: "cloudflare-memory-mcp", version: "1.0.0" });

    for (const def of TOOLS) {
      server.registerTool(
        def.name,
        { description: def.description, inputSchema: def.inputSchema },
        async (args, extra) => {
          try {
            const ctx = await this.resolveToolContext(state, (extra as { sessionId?: string }).sessionId ?? id, args);
            const result = await def.run(this.env, ctx, args);
            return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
          }
        },
      );
    }

    server.server.setNotificationHandler(InitializedNotificationSchema, async () => {
      // Ask the client (opencode) for its workspace root after it is initialized.
      void this.fetchRoots(state);
    });

    transport.onclose = () => {
      state.closed = true;
      this.sessions.delete(state.id);
    };

    state.server = server;
    state.transport = transport;

    void server.connect(transport);
    return state;
  }

  /** Deliver roots/list over the session's SSE stream, with retries for slow clients. */
  private async fetchRoots(state: SessionState): Promise<void> {
    for (const wait of [500, 2000, 5000]) {
      if (state.closed || state.roots.length > 0) return;
      await delay(wait);
      try {
        const res = (await state.server.server.request({ method: "roots/list" }, ListRootsRequestSchema, {
          timeout: 8000,
        })) as { roots?: { uri: string; name?: string }[] };
        if (res?.roots?.length) {
          state.roots = res.roots;
          return;
        }
      } catch {
        // Client does not answer roots/list (or not yet) - other identity sources still work.
      }
    }
  }

  /**
   * Project identity resolution, in order:
   *   1. explicit project_root / project_id tool argument (LLM-driven; cached for the session)
   *   2. identity cached from an earlier call in this session
   *   3. x-project-id / x-project-root headers
   *   4. MCP roots (automatic folder detection when the client supports it)
   */
  private async resolveToolContext(
    state: SessionState,
    sessionId: string,
    args: Record<string, unknown>,
  ): Promise<ToolContext> {
    const explicitRoot = typeof args.project_root === "string" && args.project_root.trim();
    const explicitId = typeof args.project_id === "string" && args.project_id.trim();

    if (explicitRoot) {
      const root = explicitRoot as string;
      const ctx: ToolContext = {
        projectId: await projectIdFromRoot(root),
        rootUri: root,
        displayName: displayNameFromRoot(root),
      };
      state.identity = ctx;
      return ctx;
    }

    if (explicitId) {
      const ctx: ToolContext = { projectId: (explicitId as string).trim() };
      state.identity = ctx;
      return ctx;
    }

    if (state.identity) return state.identity;

    const active = this.sessions.get(sessionId) ?? state;
    if (active.headerProjectId) {
      const ctx: ToolContext = { projectId: active.headerProjectId };
      state.identity = ctx;
      return ctx;
    }
    if (active.headerProjectRoot) {
      const ctx: ToolContext = {
        projectId: await projectIdFromRoot(active.headerProjectRoot),
        rootUri: active.headerProjectRoot,
        displayName: displayNameFromRoot(active.headerProjectRoot),
      };
      state.identity = ctx;
      return ctx;
    }
    if (active.roots?.length) {
      const rootUri = active.roots[0].uri;
      const ctx: ToolContext = {
        projectId: await projectIdFromRoot(rootUri),
        rootUri,
        displayName: displayNameFromRoot(rootUri),
      };
      state.identity = ctx;
      return ctx;
    }

    throw new Error(
      "No project identity found. Pass project_root (your current working folder) or project_id to this tool - " +
        "it will be remembered for the rest of the session. Alternatively call identify_project once.",
    );
  }
}
