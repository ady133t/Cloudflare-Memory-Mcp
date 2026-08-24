import type { Env } from "./env.d";
import {
  deleteProject,
  getGraph,
  getProject,
  getProjectStats,
  getRecentEdges,
  getRecentNotes,
  getTopEntities,
  listProjects,
} from "./store";

export async function apiProjects(env: Env): Promise<Response> {
  const projects = await listProjects(env);
  return Response.json({ projects });
}

export async function apiProjectGraph(env: Env, projectId: string): Promise<Response> {
  const project = await getProject(env, projectId);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
  const graph = await getGraph(env, projectId);
  return Response.json(graph);
}

export async function apiDeleteProject(env: Env, projectId: string): Promise<Response> {
  const deleted = await deleteProject(env, projectId);
  if (!deleted) return Response.json({ error: "Project not found" }, { status: 404 });
  return Response.json({ deleted: true });
}

export async function apiProjectDetail(env: Env, projectId: string): Promise<Response> {
  const project = await getProject(env, projectId);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
  const [stats, recentNotes, topEntities, recentEdges] = await Promise.all([
    getProjectStats(env, projectId),
    getRecentNotes(env, projectId, 25),
    getTopEntities(env, projectId, 20),
    getRecentEdges(env, projectId, 20),
  ]);
  return Response.json({ project, stats, recentNotes, topEntities, recentEdges });
}
