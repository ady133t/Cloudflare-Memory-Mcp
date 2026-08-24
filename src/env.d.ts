import type { McpSession } from "./session-do";

export interface Env {
  DB: D1Database;
  VECTORIZE: Vectorize;
  MEMORY_KV: KVNamespace;
  AI: Ai;
  MCP_SESSION: DurableObjectNamespace<McpSession>;
  MEMORY_AUTH_TOKEN?: string;
}

export interface NoteRow {
  id: string;
  project_id: string;
  content: string;
  type: string;
  tags: string;
  source: string | null;
  created_at: string;
  updated_at: string;
}
