import type { Env, NoteRow } from "./env.d";

export interface Note {
  id: string;
  projectId: string;
  content: string;
  type: string;
  tags: string[];
  source: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewNote {
  id: string;
  projectId: string;
  content: string;
  type: string;
  tags: string[];
  source: string | null;
  createdAt: string;
}

export interface EdgeInput {
  source: string;
  relation: string;
  target: string;
  weight?: number;
}

export interface NodeInput {
  entity: string;
  type?: string;
  metadata?: Record<string, unknown>;
}

const RECENT_CACHE_TTL = 300; // seconds

function rowToNote(row: NoteRow): Note {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tags ?? "[]");
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    projectId: row.project_id,
    content: row.content,
    type: row.type,
    tags,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function recentCacheKey(projectId: string): string {
  return `recent:${projectId}`;
}

export async function ensureProject(env: Env, projectId: string, rootUri: string, displayName?: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO projects (id, root_uri, display_name, created_at, last_active_at)
     VALUES (?1, ?2, ?3, ?4, ?4)
     ON CONFLICT(id) DO UPDATE SET
       root_uri = excluded.root_uri,
       display_name = COALESCE(excluded.display_name, projects.display_name),
       last_active_at = excluded.last_active_at`,
  )
    .bind(projectId, rootUri, displayName ?? null, now)
    .run();
}

export async function insertNote(env: Env, note: NewNote, embedding: number[]): Promise<Note> {
  const now = note.createdAt;
  const tagsJson = JSON.stringify(note.tags);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO notes (id, project_id, content, type, tags, source, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`,
    ).bind(note.id, note.projectId, note.content, note.type, tagsJson, note.source, now),
    env.DB.prepare(
      `INSERT INTO notes_fts (note_id, project_id, content) VALUES (?1, ?2, ?3)`,
    ).bind(note.id, note.projectId, note.content),
  ]);

  await env.VECTORIZE.upsert([
    {
      id: note.id,
      values: embedding,
      namespace: note.projectId,
      metadata: {
        project_id: note.projectId,
        type: note.type,
        ts: now,
        content: note.content.slice(0, 200),
      },
    },
  ]);

  await env.MEMORY_KV.delete(recentCacheKey(note.projectId));
  return { ...note, updatedAt: now };
}

export async function getNotesByIds(env: Env, projectId: string, ids: string[]): Promise<Note[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const stmt = env.DB.prepare(
    `SELECT * FROM notes WHERE project_id = ?1 AND id IN (${placeholders})`,
  ).bind(projectId, ...ids);
  const { results } = await stmt.all<NoteRow>();
  const byId = new Map(results.map((r) => [r.id, rowToNote(r)]));
  return ids.map((id) => byId.get(id)).filter((n): n is Note => Boolean(n));
}

export async function getRecentNotes(env: Env, projectId: string, limit: number): Promise<Note[]> {
  const cached = await env.MEMORY_KV.get(recentCacheKey(projectId), "json").catch(() => null);
  if (Array.isArray(cached) && cached.length > 0 && limit <= cached.length) {
    return cached.slice(0, limit);
  }
  const { results } = await env.DB.prepare(
    `SELECT * FROM notes WHERE project_id = ?1 ORDER BY updated_at DESC LIMIT ?2`,
  )
    .bind(projectId, Math.min(limit, 50))
    .all<NoteRow>();
  const notes = results.map(rowToNote);
  if (notes.length > 0) {
    await env.MEMORY_KV.put(recentCacheKey(projectId), JSON.stringify(notes), {
      expirationTtl: RECENT_CACHE_TTL,
    }).catch(() => {});
  }
  return notes;
}

export async function searchNotes(env: Env, projectId: string, query: string, limit: number): Promise<Note[]> {
  const match = buildFtsQuery(query);
  if (!match) return [];
  const { results } = await env.DB.prepare(
    `SELECT notes.*, snippet(notes_fts, 2, '[[', ']]', '…', 8) AS snippet
     FROM notes_fts
     JOIN notes ON notes.id = notes_fts.note_id
     WHERE notes_fts MATCH ?1 AND notes_fts.project_id = ?2
     ORDER BY rank
     LIMIT ?3`,
  )
    .bind(match, projectId, Math.min(limit, 50))
    .all<NoteRow & { snippet: string }>();
  return results.map((r) => ({ ...rowToNote(r), snippet: r.snippet }));
}

export async function deleteNote(env: Env, projectId: string, noteId: string): Promise<boolean> {
  const existing = await env.DB.prepare(`SELECT id FROM notes WHERE id = ?1 AND project_id = ?2`)
    .bind(noteId, projectId)
    .first();
  if (!existing) return false;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM notes WHERE id = ?1 AND project_id = ?2`).bind(noteId, projectId),
    env.DB.prepare(`DELETE FROM notes_fts WHERE note_id = ?1 AND project_id = ?2`).bind(noteId, projectId),
  ]);
  await env.VECTORIZE.deleteByIds([noteId]).catch(() => {});
  await env.MEMORY_KV.delete(recentCacheKey(projectId)).catch(() => {});
  return true;
}

export async function upsertNode(
  env: Env,
  projectId: string,
  node: NodeInput,
): Promise<{ id: string; entity: string; type: string }> {
  const now = new Date().toISOString();
  const id = await hashId(`${projectId}|node|${node.entity}`);
  const type = node.type ?? "concept";
  const metadata = JSON.stringify(node.metadata ?? {});
  await env.DB.prepare(
    `INSERT INTO nodes (id, project_id, entity, type, metadata, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
     ON CONFLICT(project_id, entity) DO UPDATE SET
       type = excluded.type,
       metadata = excluded.metadata,
       updated_at = excluded.updated_at`,
  )
    .bind(id, projectId, node.entity, type, metadata, now)
    .run();
  return { id, entity: node.entity, type };
}

export async function upsertEdge(env: Env, projectId: string, edge: EdgeInput): Promise<void> {
  const now = new Date().toISOString();
  const id = await hashId(`${projectId}|edge|${edge.source}|${edge.relation}|${edge.target}`);
  await env.DB.prepare(
    `INSERT INTO edges (id, project_id, source, relation, target, weight, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(project_id, source, relation, target) DO UPDATE SET
       weight = excluded.weight`,
  )
    .bind(id, projectId, edge.source, edge.relation, edge.target, edge.weight ?? 1.0, now)
    .run();
}

export interface GraphNeighbor {
  entity: string;
  depth: number;
  path: string;
  relation: string;
  source: string;
}

/**
 * Breadth-first traversal from a seed entity following outgoing edges,
 * up to `depth` hops. Uses a recursive CTE.
 */
export async function getNeighbors(
  env: Env,
  projectId: string,
  entity: string,
  depth: number,
  relation?: string,
): Promise<GraphNeighbor[]> {
  const d = Math.min(Math.max(depth, 1), 3);
  const relationFilter = relation ? `AND e.relation = ?3` : ``;
  const params: (string | number)[] = [projectId, entity, ...(relation ? [relation] : [])];

  const sql = `
    WITH RECURSIVE reach(entity, depth, path, relation, source) AS (
      SELECT n.entity, 0, n.entity, '', '' FROM nodes n
      WHERE n.project_id = ?1 AND n.entity = ?2
      UNION
      SELECT e.target, r.depth + 1, r.path || ' > ' || e.relation || ' > ' || e.target, e.relation, e.source
      FROM reach r
      JOIN edges e ON e.project_id = ?1 AND e.source = r.entity AND r.depth < ?${params.length + 1}
      ${relationFilter}
    )
    SELECT entity, depth, path, relation, source FROM reach
    ORDER BY depth, path
    LIMIT 200`;

  const { results } = await env.DB.prepare(sql).bind(...params, d).all<GraphNeighbor>();
  return results;
}

export interface TopEntity {
  entity: string;
  type: string;
  degree: number;
  updated_at: string;
}

export async function getTopEntities(env: Env, projectId: string, limit: number): Promise<TopEntity[]> {
  const { results } = await env.DB.prepare(
    `SELECT n.entity, n.type, n.updated_at,
            (SELECT COUNT(*) FROM edges e WHERE e.project_id = n.project_id AND (e.source = n.entity OR e.target = n.entity)) AS degree
     FROM nodes n
     WHERE n.project_id = ?1
     ORDER BY degree DESC, n.updated_at DESC
     LIMIT ?2`,
  )
    .bind(projectId, Math.min(limit, 50))
    .all<TopEntity>();
  return results;
}

export interface RecentEdge {
  source: string;
  relation: string;
  target: string;
  weight: number;
  created_at: string;
}

export async function getRecentEdges(env: Env, projectId: string, limit: number): Promise<RecentEdge[]> {
  const { results } = await env.DB.prepare(
    `SELECT source, relation, target, weight, created_at
     FROM edges WHERE project_id = ?1
     ORDER BY created_at DESC LIMIT ?2`,
  )
    .bind(projectId, Math.min(limit, 50))
    .all<RecentEdge>();
  return results;
}

export interface GraphData {
  nodes: Array<{ entity: string; type: string; degree: number }>;
  edges: Array<{ source: string; relation: string; target: string }>;
}

/** Full nodes + edges for the dashboard graph view (bounded for cheap queries). */
export async function getGraph(env: Env, projectId: string): Promise<GraphData> {
  const [nodesRes, edgesRes] = await Promise.all([
    env.DB.prepare(
      `SELECT n.entity, n.type,
              (SELECT COUNT(*) FROM edges e WHERE e.project_id = n.project_id
                 AND (e.source = n.entity OR e.target = n.entity)) AS degree
       FROM nodes n WHERE n.project_id = ?1
       ORDER BY degree DESC, n.entity ASC LIMIT 500`,
    )
      .bind(projectId)
      .all<{ entity: string; type: string; degree: number }>(),
    env.DB.prepare(
      `SELECT source, relation, target FROM edges WHERE project_id = ?1 LIMIT 1000`,
    )
      .bind(projectId)
      .all<{ source: string; relation: string; target: string }>(),
  ]);
  const nodeSet = new Set(nodesRes.results.map((n) => n.entity));
  const edges = edgesRes.results.filter((e) => nodeSet.has(e.source) && nodeSet.has(e.target));
  return { nodes: nodesRes.results, edges };
}

export interface ProjectStats {
  notes: number;
  nodes: number;
  edges: number;
}

export async function getProjectStats(env: Env, projectId: string): Promise<ProjectStats> {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM notes WHERE project_id = ?1) AS notes,
       (SELECT COUNT(*) FROM nodes WHERE project_id = ?1) AS nodes,
       (SELECT COUNT(*) FROM edges WHERE project_id = ?1) AS edges`,
  )
    .bind(projectId)
    .first<ProjectStats>();
  return row ?? { notes: 0, nodes: 0, edges: 0 };
}

export async function listProjects(env: Env): Promise<
  Array<{
    id: string;
    root_uri: string;
    display_name: string | null;
    created_at: string;
    last_active_at: string;
    notes: number;
    nodes: number;
    edges: number;
  }>
> {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.root_uri, p.display_name, p.created_at, p.last_active_at,
            (SELECT COUNT(*) FROM notes n WHERE n.project_id = p.id) AS notes,
            (SELECT COUNT(*) FROM nodes no WHERE no.project_id = p.id) AS nodes,
            (SELECT COUNT(*) FROM edges e WHERE e.project_id = p.id) AS edges
     FROM projects p
     ORDER BY p.last_active_at DESC`,
  ).all();
  return results as Array<{
    id: string;
    root_uri: string;
    display_name: string | null;
    created_at: string;
    last_active_at: string;
    notes: number;
    nodes: number;
    edges: number;
  }>;
}

export async function getProject(env: Env, projectId: string): Promise<Record<string, unknown> | null> {
  return env.DB.prepare(`SELECT * FROM projects WHERE id = ?1`).bind(projectId).first();
}

/**
 * Delete a project and everything scoped to it: notes + FTS rows + graph,
 * the project row itself, its cached recent list, and its vector embeddings
 * (removed asynchronously from the Vectorize index).
 */
export async function deleteProject(env: Env, projectId: string): Promise<boolean> {
  const project = await getProject(env, projectId);
  if (!project) return false;

  const { results } = await env.DB.prepare(`SELECT id FROM notes WHERE project_id = ?1`)
    .bind(projectId)
    .all<{ id: string }>();
  if (results.length > 0) {
    await env.VECTORIZE.deleteByIds(results.map((r) => r.id)).catch(() => {});
  }

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM notes_fts WHERE project_id = ?1`).bind(projectId),
    env.DB.prepare(`DELETE FROM notes WHERE project_id = ?1`).bind(projectId),
    env.DB.prepare(`DELETE FROM edges WHERE project_id = ?1`).bind(projectId),
    env.DB.prepare(`DELETE FROM nodes WHERE project_id = ?1`).bind(projectId),
    env.DB.prepare(`DELETE FROM projects WHERE id = ?1`).bind(projectId),
  ]);

  await env.MEMORY_KV.delete(recentCacheKey(projectId)).catch(() => {});
  return true;
}

function buildFtsQuery(query: string): string {
  const tokens = query.split(/\s+/).filter(Boolean).slice(0, 20);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(" AND ");
}

async function hashId(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
