import type { Env } from "./env.d";
import { apiDeleteProject, apiProjectDetail, apiProjectGraph, apiProjects } from "./api";
import { renderDashboard } from "./web";

export { McpSession } from "./session-do";

function authorized(request: Request, env: Env): boolean {
  if (!env.MEMORY_AUTH_TOKEN) return true;
  const header = request.headers.get("authorization");
  return header === `Bearer ${env.MEMORY_AUTH_TOKEN}`;
}

const json = (data: unknown, status = 200): Response =>
  Response.json(data, { status, headers: { "Access-Control-Allow-Origin": "*" } });

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/" || path === "/index.html") {
      return new Response(renderDashboard(), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (path === "/api/health") {
      return json({ ok: true, service: "cloudflare-memory-mcp", time: new Date().toISOString() });
    }

    if (path.startsWith("/api/")) {
      if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
      if (path === "/api/projects") {
        return apiProjects(env);
      }
      const mGraph = path.match(/^\/api\/projects\/([^/]+)\/graph$/);
      if (mGraph) {
        return apiProjectGraph(env, decodeURIComponent(mGraph[1]));
      }
      const m = path.match(/^\/api\/projects\/([^/]+)$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (request.method === "DELETE") {
          return apiDeleteProject(env, id);
        }
        return apiProjectDetail(env, id);
      }
      return json({ error: "Not found" }, 404);
    }

    if (path === "/mcp") {
      if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
      // Route all MCP traffic (GET/POST/DELETE, with or without a session id)
      // to the single session Durable Object so every message for a session
      // lands on the same isolate.
      const stub = env.MCP_SESSION.get(env.MCP_SESSION.idFromName("main"));
      return stub.fetch(request);
    }

    return json({ error: "Not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
