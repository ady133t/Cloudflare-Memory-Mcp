# AGENTS.md

This file is the reference template for using the Cloudflare Memory MCP server.
Copy it into any project where you want per-project memory, and set
`PROJECT_ROOT` to that project's directory.

## Memory usage rules

When using the memory MCP tools (`memory_*`), follow these rules:

1. **Pass `project_root` on the first memory call of each session.** Use your
   current working directory (run `pwd` in a shell if unsure). The server
   remembers it for the rest of the session, so later calls can omit it.
   - For this project: `project_root: "D:\Development Tools\Cloudflare Memory MCP"`
2. **`remember` durable knowledge** — decisions, architecture facts, API
   contracts, gotchas. Use `type: "decision" | "fact" | "memory"` and attach
   `entities`/`relations` to grow the knowledge graph.
3. **Before asking questions**, check memory first:
   - `query_memory` for semantic recall (recall by meaning).
   - `search_memory` for exact keyword matches (fastest, instant).
   - `query_graph` to explore how entities relate.
4. **`get_project_context`** gives the full picture: stats, recent memories,
   top entities, recent relations. Call it when a session needs a memory recap.
5. **Never invent `project_id`** — always derive it from `project_root`.

## Available memory tools

- `identify_project` — lock the project identity for the session (returns the id)
- `remember` — save a note (embeds it for semantic recall; optional entities/relations)
- `query_memory` — semantic/vector search
- `search_memory` — exact keyword search (FTS5)
- `get_recent_memories` — latest notes
- `get_project_context` — overview bundle (stats + memories + graph)
- `add_entity` / `add_relation` — build the knowledge graph
- `query_graph` — entity neighbors (depth 1–3) or most-connected entities
- `forget` — delete a note + its embedding

## Project notes

This repository is the memory MCP server itself (Cloudflare Worker: D1 + Vectorize + Workers AI + Durable Object session host). Deployment and setup commands live in `README.md`.
