import { z } from "zod";
import type { Env } from "./env.d";
import { embedText } from "./embed";
import { displayNameFromRoot } from "./identity";
import {
  deleteNote,
  ensureProject,
  getNeighbors,
  getNotesByIds,
  getProjectStats,
  getRecentEdges,
  getRecentNotes,
  getTopEntities,
  insertNote,
  searchNotes,
  upsertEdge,
  upsertNode,
  type EdgeInput,
} from "./store";

export interface ToolContext {
  projectId: string;
  rootUri?: string;
  displayName?: string;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: z.ZodRawShape;
  run(env: Env, ctx: ToolContext, args: Record<string, unknown>): Promise<unknown>;
}

interface EntityArg {
  name: string;
  type?: string;
  metadata?: Record<string, unknown>;
}

interface RelationArg {
  source: string;
  relation: string;
  target: string;
  weight?: number;
}

const projectIdField = z
  .string()
  .describe(
    "Optional explicit project id (sha256 of the folder path). Only needed to override the folder detected from MCP roots.",
  )
  .optional();

const projectRootField = z
  .string()
  .describe(
    "The current project's folder path or file:// URI (your working directory). Pass it on the first memory call of a session; the server remembers it for the rest of the session.",
  )
  .optional();

const NOTE_TYPES = ["memory", "decision", "fact", "todo", "note"] as const;

export const TOOLS: ToolDef[] = [
  {
    name: "remember",
    description:
      "Save a memory note for the current project. Optionally attach entities and relations to grow the knowledge graph, and choose a type so semantic queries can be filtered.",
    inputSchema: {
      content: z.string().min(1).describe("The memory content to store."),
      type: z.enum(NOTE_TYPES).describe("Category of the memory.").optional(),
      tags: z.array(z.string().max(40)).max(20).describe("Optional tags.").optional(),
      entities: z
        .array(
          z.object({
            name: z.string().min(1),
            type: z.string().describe("Node type, e.g. concept, file, module, function, person.").optional(),
            metadata: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .max(25)
        .describe("Entities this memory is about; upserted into the graph.")
        .optional(),
      relations: z
        .array(
          z.object({
            source: z.string().min(1),
            relation: z.string().min(1).describe("e.g. depends_on, uses, part_of, related_to."),
            target: z.string().min(1),
            weight: z.number().min(0).max(1).optional(),
          }),
        )
        .max(50)
        .describe("Relationships to add to the graph.")
        .optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const content = args.content as string;
      const type = (args.type as string) ?? "note";
      const tags = (args.tags as string[]) ?? [];
      const entities = (args.entities as EntityArg[] | undefined) ?? [];
      const relations = (args.relations as RelationArg[] | undefined) ?? [];

      await ensureProject(env, ctx.projectId, ctx.rootUri ?? ctx.projectId, ctx.displayName);

      const now = new Date().toISOString();
      const embedding = await embedText(env, content);
      const note = await insertNote(
        env,
        {
          id: crypto.randomUUID(),
          projectId: ctx.projectId,
          content,
          type,
          tags,
          source: "mcp:remember",
          createdAt: now,
        },
        embedding,
      );

      for (const e of entities) {
        await upsertNode(env, ctx.projectId, { entity: e.name, type: e.type, metadata: e.metadata });
      }
      for (const r of relations) {
        await upsertNode(env, ctx.projectId, { entity: r.source });
        await upsertNode(env, ctx.projectId, { entity: r.target });
        await upsertEdge(env, ctx.projectId, r as EdgeInput);
      }

      return {
        note,
        graph: {
          entitiesAdded: entities.length,
          relationsAdded: relations.length,
        },
      };
    },
  },

  {
    name: "query_memory",
    description:
      "Semantic (vector) search over the current project's memories. Use for recall by meaning when you do not know the exact wording. Note: a note is semantically queryable a few seconds after remember (Vectorize mutations are async).",
    inputSchema: {
      query: z.string().min(1).describe("The semantic query."),
      top_k: z.number().int().min(1).max(20).describe("Number of results (default 5).").optional(),
      type: z.enum(NOTE_TYPES).describe("Only return memories of this type.").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const query = args.query as string;
      const topK = (args.top_k as number | undefined) ?? 5;
      const type = args.type as string | undefined;

      const vector = await embedText(env, query);
      const opts: Record<string, unknown> = { namespace: ctx.projectId, topK, returnMetadata: "all" };
      if (type) opts.filter = { type: { $eq: type } };

      let res: { matches?: Array<{ id: string; score: number; metadata?: Record<string, unknown> }> };
      try {
        res = (await env.VECTORIZE.query(vector, opts as never)) as typeof res;
      } catch {
        if (type) {
          delete opts.filter;
          res = (await env.VECTORIZE.query(vector, opts as never)) as typeof res;
        } else {
          throw new Error("Vector search failed. Is the index deployed and configured?");
        }
      }

      const matches = res?.matches ?? [];
      const notes = await getNotesByIds(
        env,
        ctx.projectId,
        matches.map((m) => m.id),
      );
      const scoreById = new Map(matches.map((m) => [m.id, m.score]));
      return {
        results: notes.map((n) => ({ note: n, score: scoreById.get(n.id) ?? null })),
        count: notes.length,
      };
    },
  },

  {
    name: "search_memory",
    description:
      "Exact keyword (FTS5) search over the current project's memories. Use when you know a term or name and want matches containing it.",
    inputSchema: {
      query: z.string().min(1).describe("Keywords to match. Multiple terms are ANDed."),
      limit: z.number().int().min(1).max(50).describe("Max results (default 10).").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const results = await searchNotes(env, ctx.projectId, args.query as string, (args.limit as number | undefined) ?? 10);
      return { results, count: results.length };
    },
  },

  {
    name: "get_recent_memories",
    description: "List the most recently updated memories for the current project.",
    inputSchema: {
      limit: z.number().int().min(1).max(50).describe("Max results (default 10).").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const notes = await getRecentNotes(env, ctx.projectId, (args.limit as number | undefined) ?? 10);
      return { notes, count: notes.length };
    },
  },

  {
    name: "add_entity",
    description: "Add or update an entity (node) in the current project's knowledge graph.",
    inputSchema: {
      name: z.string().min(1).describe("Entity name, e.g. 'auth-service' or 'user-login-flow'."),
      type: z.string().describe("Node type: concept, file, module, function, person, etc.").optional(),
      metadata: z.record(z.string(), z.unknown()).describe("Arbitrary JSON metadata for the node.").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      await ensureProject(env, ctx.projectId, ctx.rootUri ?? ctx.projectId, ctx.displayName);
      const node = await upsertNode(env, ctx.projectId, {
        entity: args.name as string,
        type: args.type as string | undefined,
        metadata: args.metadata as Record<string, unknown> | undefined,
      });
      return { node };
    },
  },

  {
    name: "add_relation",
    description: "Add or update a directed relationship between two entities in the current project's graph.",
    inputSchema: {
      source: z.string().min(1),
      relation: z.string().min(1).describe("e.g. depends_on, uses, part_of, related_to, implements."),
      target: z.string().min(1),
      weight: z.number().min(0).max(1).optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      await ensureProject(env, ctx.projectId, ctx.rootUri ?? ctx.projectId, ctx.displayName);
      const source = args.source as string;
      const target = args.target as string;
      await upsertNode(env, ctx.projectId, { entity: source });
      await upsertNode(env, ctx.projectId, { entity: target });
      await upsertEdge(env, ctx.projectId, {
        source,
        relation: args.relation as string,
        target,
        weight: args.weight as number | undefined,
      });
      return { edge: { source, relation: args.relation, target } };
    },
  },

  {
    name: "query_graph",
    description:
      "Explore the current project's knowledge graph. Pass an entity to see its neighbors within N hops, or omit it to list the most-connected entities.",
    inputSchema: {
      entity: z.string().describe("Seed entity name. If omitted, returns the most-connected entities.").optional(),
      relation: z.string().describe("Only traverse edges with this relation label.").optional(),
      depth: z.number().int().min(1).max(3).describe("Hop depth (default 1, max 3).").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const entity = args.entity as string | undefined;
      const depth = (args.depth as number | undefined) ?? 1;
      const relation = args.relation as string | undefined;
      if (entity) {
        const neighbors = await getNeighbors(env, ctx.projectId, entity, depth, relation);
        return { seed: entity, depth, neighbors };
      }
      const top = await getTopEntities(env, ctx.projectId, 20);
      return { topEntities: top };
    },
  },

  {
    name: "forget",
    description: "Delete a memory note (and its vector embedding) from the current project.",
    inputSchema: {
      note_id: z.string().min(1).describe("The note id, as returned by remember/query_memory/search_memory."),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const deleted = await deleteNote(env, ctx.projectId, args.note_id as string);
      return { deleted };
    },
  },

  {
    name: "get_project_context",
    description:
      "Bundle the current project's memory overview: stats, recent memories, top entities and recent relations. Call this explicitly when you need the full picture.",
    inputSchema: {
      limit: z.number().int().min(1).max(25).describe("How many recent memories to include (default 5).").optional(),
      project_id: projectIdField,
      project_root: projectRootField,
    },
    async run(env, ctx, args) {
      const limit = (args.limit as number | undefined) ?? 5;
      await ensureProject(env, ctx.projectId, ctx.rootUri ?? ctx.projectId, ctx.displayName);
      const [stats, recentNotes, topEntities, recentEdges] = await Promise.all([
        getProjectStats(env, ctx.projectId),
        getRecentNotes(env, ctx.projectId, limit),
        getTopEntities(env, ctx.projectId, 10),
        getRecentEdges(env, ctx.projectId, 10),
      ]);
      return {
        projectId: ctx.projectId,
        displayName: ctx.displayName ?? displayNameFromRoot(ctx.rootUri ?? ""),
        stats,
        recentMemories: recentNotes,
        topEntities,
        recentRelations: recentEdges,
      };
    },
  },

  {
    name: "identify_project",
    description:
      "Resolve and lock the current project's identity for this session. Call this once with your working folder, or simply pass project_root (or project_id) to any other tool - it is remembered for the rest of the session. Returns the project id that scopes all memory operations.",
    inputSchema: {
      project_root: projectRootField,
      project_id: projectIdField,
    },
    async run(_env, ctx) {
      return {
        projectId: ctx.projectId,
        rootUri: ctx.rootUri ?? null,
        displayName: ctx.displayName ?? null,
      };
    },
  },
];
