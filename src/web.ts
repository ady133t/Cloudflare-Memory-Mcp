/**
 * Static dashboard page - shows the list of projects that have memories
 * stored in this Worker. Fetch data from /api/* with a Bearer token.
 */

export function renderDashboard(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Cloudflare Memory MCP - Projects</title>
<style>
  :root {
    --bg: #0b0f14; --panel: #121a22; --panel-2: #172230; --border: #223140;
    --text: #dbe4ee; --muted: #7d8b99; --accent: #3b82f6; --accent-2: #22d3ee;
    --danger: #ef4444; --ok: #22c55e;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 14px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { display: flex; align-items: center; gap: 12px; padding: 18px 28px;
    border-bottom: 1px solid var(--border); background: var(--panel); }
  header h1 { font-size: 16px; margin: 0; font-weight: 600; }
  header .badge { color: var(--accent-2); font-size: 12px; }
  main { max-width: 960px; margin: 0 auto; padding: 24px 28px; }
  #toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 18px; }
  input[type=search], input[type=password] { background: var(--panel); color: var(--text);
    border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; width: 100%; }
  button { background: var(--accent); color: #fff; border: 0; border-radius: 8px;
    padding: 8px 14px; cursor: pointer; font-weight: 600; }
  button.secondary { background: var(--panel-2); border: 1px solid var(--border); color: var(--text); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
    padding: 14px 16px; cursor: pointer; transition: border-color .15s; }
  .card:hover { border-color: var(--accent); }
  .card .name { font-weight: 600; font-size: 15px; margin-bottom: 4px; word-break: break-all; }
  .card .uri { color: var(--muted); font-size: 11px; word-break: break-all; margin-bottom: 10px; }
  .stats { display: flex; gap: 14px; font-size: 12px; color: var(--muted); }
  .stats b { color: var(--text); }
  .empty { color: var(--muted); padding: 40px 0; text-align: center; }
  #detail { position: fixed; inset: 0; background: rgba(4,8,12,.8); display: none;
    align-items: flex-start; justify-content: center; overflow-y: auto; padding: 40px 16px; }
  #detail .panel { background: var(--panel); border: 1px solid var(--border);
    border-radius: 12px; max-width: 760px; width: 100%; padding: 20px 24px; }
  #detail h2 { margin: 0 0 4px; font-size: 18px; }
  #detail .sub { color: var(--muted); font-size: 12px; word-break: break-all; margin-bottom: 16px; }
  #detail .stats-row { display: flex; gap: 22px; margin-bottom: 18px; font-size: 13px; }
  section { margin-bottom: 20px; }
  section h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .05em;
    color: var(--muted); margin: 0 0 10px; }
  .note { background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px;
    padding: 10px 12px; margin-bottom: 8px; }
  .note .meta { font-size: 11px; color: var(--muted); margin-top: 6px; display: flex; gap: 10px; }
  .tag { display: inline-block; background: #1e293b; border-radius: 4px; padding: 1px 6px;
    font-size: 11px; color: var(--accent-2); margin-right: 4px; }
  .entity, .edge { background: var(--panel-2); border: 1px solid var(--border);
    border-radius: 8px; padding: 8px 10px; margin-bottom: 6px; font-size: 13px; }
  .edge .rel { color: var(--accent-2); }
  .graph-box { background: var(--panel-2); border: 1px solid var(--border);
    border-radius: 10px; padding: 8px; overflow: hidden; touch-action: none; }
  .graph-box svg { display: block; cursor: grab; touch-action: none; }
  .graph-box.dragging svg { cursor: grabbing; }
  .graph-svg .g-label { font-size: 11px; fill: var(--text); pointer-events: none; }
  .graph-svg .g-node { cursor: pointer; transition: opacity .15s; }
  .graph-svg .g-edge { transition: opacity .15s; }
  .graph-svg .dim { opacity: 0.08; }
  .graph-legend { font-size: 11px; color: var(--muted); margin: 6px 0 0; display: flex; gap: 14px; flex-wrap: wrap;
    align-items: center; }
  .graph-legend .sw { display: inline-block; width: 9px; height: 9px; border-radius: 50%;
    margin-right: 4px; vertical-align: baseline; }
  .zbtn { background: var(--panel); border: 1px solid var(--border); color: var(--text);
    border-radius: 6px; padding: 2px 9px; font-size: 12px; cursor: pointer; }
  .zbtn:hover { border-color: var(--accent); }
  .mono { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; }
  .close { float: right; }
  .btn-danger { background: var(--danger); margin-left: 6px; }
  .loading { color: var(--muted); }
  .error { color: var(--danger); }
</style>
</head>
<body>
<header>
  <h1>Cloudflare Memory MCP <span class="badge">projects</span></h1>
  <span id="auth-state" style="margin-left:auto"></span>
</header>
<main>
  <div id="toolbar">
    <input id="q" type="search" placeholder="Filter projects…" autocomplete="off" />
    <button id="refresh" class="secondary">Refresh</button>
  </div>
  <div id="projects" class="grid loading">Loading…</div>
  <div id="empty" class="empty" style="display:none">No projects with memories yet.
    Use the <span class="mono">remember</span> tool from opencode in a project folder to create one.</div>
</main>

<div id="detail"><div class="panel" id="detail-panel"></div></div>

<script>
const $ = (s) => document.querySelector(s);
let token = localStorage.getItem("memory_token") || "";
let projects = [];

function authHeaders() {
  const h = { "Content-Type": "application/json" };
  if (token) h["Authorization"] = "Bearer " + token;
  return h;
}

async function jget(url) {
  const res = await fetch(url, { headers: authHeaders() });
  if (res.status === 401) throw new Error("unauthorized");
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function load() {
  const box = $("#projects");
  try {
    const data = await jget("/api/projects");
    projects = data.projects || [];
    $("#auth-state").textContent = "";
    render();
  } catch (e) {
    if (e.message === "unauthorized") {
      box.className = "";
      box.innerHTML = '<div class="error">Enter your MEMORY_AUTH_TOKEN:</div>';
      const input = document.createElement("input");
      input.type = "password";
      input.placeholder = "Bearer token";
      input.style.marginTop = "8px";
      input.onchange = function () {
        token = input.value.trim();
        localStorage.setItem("memory_token", token);
        load();
      };
      box.appendChild(input);
    } else {
      box.className = "";
      box.innerHTML = '<div class="error">Failed to load: ' + e.message + "</div>";
    }
  }
}

function render() {
  const box = $("#projects");
  const term = ($("#q").value || "").toLowerCase();
  const list = projects.filter(function (p) {
    return (p.display_name || "").toLowerCase().indexOf(term) !== -1 || p.id.indexOf(term) !== -1;
  });
  $("#empty").style.display = list.length ? "none" : "block";
  box.className = "grid";
  box.innerHTML = "";
  for (const p of list) {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML =
      '<div class="name"></div><div class="uri mono"></div>' +
      '<div class="stats"><span><b class="n"></b> memories</span>' +
      '<span><b class="no"></b> entities</span><span><b class="e"></b> relations</span>' +
      '<span>last active <b class="t"></b></span></div>';
    card.querySelector(".name").textContent = p.display_name || "untitled project";
    card.querySelector(".uri").textContent = p.root_uri;
    card.querySelector(".n").textContent = p.notes;
    card.querySelector(".no").textContent = p.nodes;
    card.querySelector(".e").textContent = p.edges;
    card.querySelector(".t").textContent = new Date(p.last_active_at).toLocaleString();
    card.onclick = function () { openDetail(p.id); };
    box.appendChild(card);
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
  });
}

function noteCard(n) {
  let tags = "";
  (n.tags || []).forEach(function (t) { tags += '<span class="tag">' + esc(t) + "</span>"; });
  return '<div class="note"><div>' + esc(n.content) +
    '</div><div class="meta"><span class="tag">' + esc(n.type) + "</span>" + tags +
    '<span>updated ' + esc(new Date(n.updated_at).toLocaleString()) + "</span>" +
    '<span class="mono">' + esc(n.id) + "</span></div></div>";
}

function closeDetail() {
  document.getElementById("detail").style.display = "none";
}

async function openDetail(id) {
  const panel = $("#detail-panel");
  $("#detail").style.display = "flex";
  panel.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const d = await jget("/api/projects/" + encodeURIComponent(id));
    const p = d.project, stats = d.stats;
    let notes = "";
    (d.recentNotes || []).forEach(function (n) { notes += noteCard(n); });
    let entities = "";
    (d.topEntities || []).forEach(function (t) {
      entities += '<div class="entity"><b>' + esc(t.entity) + "</b> <span class='tag'>" + esc(t.type) +
        "</span> &middot; degree " + t.degree + "</div>";
    });
    let edges = "";
    (d.recentEdges || []).forEach(function (e) {
      edges += '<div class="edge"><b>' + esc(e.source) + "</b> <span class='rel'>" + esc(e.relation) +
        "</span> <b>" + esc(e.target) + "</b></div>";
    });
    panel.innerHTML =
      '<button class="close secondary" onclick="closeDetail()">Close</button>' +
      '<button class="close secondary btn-danger" id="del-project">Delete project</button>' +
      "<h2>" + esc(p.display_name || "untitled project") + "</h2>" +
      '<div class="sub mono">' + esc(p.root_uri) + "<br/>project id: " + esc(p.id) + "</div>" +
      '<div class="stats-row">' +
      "<span><b>" + stats.notes + "</b> memories</span>" +
      "<span><b>" + stats.nodes + "</b> entities</span>" +
      "<span><b>" + stats.edges + "</b> relations</span>" +
      "<span>created " + esc(new Date(p.created_at).toLocaleString()) + "</span></div>" +
      "<section><h3>Recent memories</h3>" + (notes || '<div class="empty">None yet.</div>') + "</section>" +
      "<section><h3>Knowledge graph</h3><div class='graph-box' id='graph-box'><div class='loading'>Rendering…</div></div>" +
      "<div class='graph-legend' id='graph-legend'></div></section>" +
      "<section><h3>Most-connected entities</h3>" + (entities || '<div class="empty">None yet.</div>') + "</section>" +
      "<section><h3>Recent relations</h3>" + (edges || '<div class="empty">None yet.</div>') + "</section>";

    document.getElementById("del-project").addEventListener("click", async function () {
      if (!window.confirm("Delete this project and ALL of its memories, graph entities, relations, and vector embeddings? This cannot be undone.")) return;
      try {
        const res = await fetch("/api/projects/" + encodeURIComponent(id), { method: "DELETE", headers: authHeaders() });
        if (res.status === 401) throw new Error("unauthorized");
        if (!res.ok) throw new Error("HTTP " + res.status);
        closeDetail();
        load();
      } catch (e) {
        window.alert("Failed to delete project: " + e.message);
      }
    });

    const g = await jget("/api/projects/" + encodeURIComponent(id) + "/graph");
    renderGraph(document.getElementById("graph-box"), g);
  } catch (e) {
    panel.innerHTML = '<div class="error">Failed to load project: ' + esc(e.message) + "</div>";
  }
}

const GRAPH_TYPES = {
  module: "#3b82f6", service: "#22d3ee", file: "#a78bfa", concept: "#34d399",
  tool: "#f59e0b", model: "#ec4899", index: "#f97316", process: "#facc15",
  client: "#e879f9", person: "#fb7185", default: "#94a3b8",
};

function renderGraph(container, graph) {
  if (!container) return;
  if (!graph || !graph.nodes || graph.nodes.length === 0) {
    container.innerHTML = '<div class="empty">No graph data yet. Add entities/relations with the remember, add_entity or add_relation tools.</div>';
    return;
  }
  const W = Math.max(container.clientWidth - 16, 480);
  const H = 460;
  const nodes = graph.nodes.map(function (n) {
    return { entity: n.entity, type: n.type, degree: n.degree,
      x: W / 2 + (Math.random() - 0.5) * W * 0.6,
      y: H / 2 + (Math.random() - 0.5) * H * 0.6, vx: 0, vy: 0 };
  });
  const index = {};
  nodes.forEach(function (n, i) { index[n.entity] = i; });
  const edges = graph.edges.filter(function (e) {
    return index[e.source] !== undefined && index[e.target] !== undefined;
  });
  const degreeMax = Math.max.apply(null, nodes.map(function (n) { return n.degree; })) || 1;

  const C = 0.02, REST = 120, REP = 2400, ITER = 400;
  for (let iter = 0; iter < ITER; iter++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = dx * dx + dy * dy; }
        const d = Math.sqrt(d2), f = REP / d2;
        dx /= d; dy /= d;
        a.vx += dx * f; a.vy += dy * f;
        b.vx -= dx * f; b.vy -= dy * f;
      }
      a.vx += (W / 2 - a.x) * C; a.vy += (H / 2 - a.y) * C;
    }
    for (let k = 0; k < edges.length; k++) {
      const a = nodes[index[edges[k].source]], b = nodes[index[edges[k].target]];
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - REST) * 0.025;
      dx /= d; dy /= d;
      a.vx += dx * f; a.vy += dy * f;
      b.vx -= dx * f; b.vy -= dy * f;
    }
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k];
      n.vx *= 0.85; n.vy *= 0.85;
      n.x += n.vx; n.y += n.vy;
      n.x = Math.max(16, Math.min(W - 16, n.x));
      n.y = Math.max(16, Math.min(H - 16, n.y));
    }
  }

  let svg = '<svg width="100%" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" class="graph-svg">' +
    '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
    '<path d="M 0 0 L 10 5 L 0 10 z" fill="#3d5b78"/></marker></defs>' +
    '<g class="g-viewport" transform="translate(0,0) scale(1)">';
  for (let k = 0; k < edges.length; k++) {
    const e = edges[k], a = nodes[index[e.source]], b = nodes[index[e.target]];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len, uy = dy / len;
    // end the curve just before the target node so the arrowhead is visible
    const ex = b.x - ux * 14, ey = b.y - uy * 14;
    const mx = (a.x + ex) / 2, my = (a.y + ey) / 2;
    // bend perpendicular to the straight line; alternate direction for parallel edges
    const off = Math.min(len * 0.16, 22) * (k % 2 === 0 ? 1 : -1);
    const cx = mx - uy * off, cy = my + ux * off;
    svg += '<path class="g-edge" data-s="' + esc(e.source) + '" data-t="' + esc(e.target) + '"' +
      ' d="M ' + a.x + " " + a.y + " Q " + cx + " " + cy + " " + ex + " " + ey + '"' +
      ' fill="none" stroke="#3d5b78" stroke-width="1.3" marker-end="url(#arrow)"/>';
  }
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k];
    const r = 8 + (n.degree / degreeMax) * 12;
    const c = GRAPH_TYPES[n.type] || GRAPH_TYPES.default;
    svg += '<g class="g-node" data-e="' + esc(n.entity) + '" transform="translate(' + n.x + "," + n.y + ')">' +
      '<circle r="' + r + '" fill="' + c + '" fill-opacity="0.22" stroke="' + c + '" stroke-width="1.5"/>' +
      '<text y="' + (r + 13) + '" text-anchor="middle" class="g-label">' + esc(n.entity) + "</text></g>";
  }
  svg += "</g></svg>";
  container.innerHTML = svg;

  const vp = container.querySelector(".g-viewport");
  let k = 1, tx = 0, ty = 0;
  function applyTransform() {
    vp.setAttribute("transform", "translate(" + tx + "," + ty + ") scale(" + k + ")");
  }
  function zoomAt(z, cx, cy) {
    const nk = Math.min(6, Math.max(0.2, k * z));
    const ratio = nk / k;
    tx = cx - (cx - tx) * ratio;
    ty = cy - (cy - ty) * ratio;
    k = nk;
    applyTransform();
  }

  container.addEventListener("wheel", function (ev) {
    ev.preventDefault();
    const rect = container.getBoundingClientRect();
    zoomAt(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - rect.left, ev.clientY - rect.top);
  }, { passive: false });

  let dragging = false, startX = 0, startY = 0;
  container.addEventListener("pointerdown", function (ev) {
    if (ev.button !== 0) return;
    dragging = true;
    startX = ev.clientX;
    startY = ev.clientY;
    container.classList.add("dragging");
    container.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  container.addEventListener("pointermove", function (ev) {
    if (!dragging) return;
    tx += ev.clientX - startX;
    ty += ev.clientY - startY;
    startX = ev.clientX;
    startY = ev.clientY;
    applyTransform();
  });
  container.addEventListener("pointerup", function () {
    dragging = false;
    container.classList.remove("dragging");
  });
  container.addEventListener("pointerleave", function () {
    dragging = false;
    container.classList.remove("dragging");
  });
  container.addEventListener("dblclick", function () {
    k = 1; tx = 0; ty = 0;
    applyTransform();
  });

  const legend = document.getElementById("graph-legend");
  if (legend) {
    const seen = {};
    let html = "<span>wheel = zoom &middot; drag = pan &middot; double-click = reset</span>";
    for (let k = 0; k < nodes.length; k++) {
      const t = nodes[k].type;
      if (t && !seen[t] && GRAPH_TYPES[t]) {
        seen[t] = true;
        html += "<span><span class='sw' style='background:" + GRAPH_TYPES[t] + "'></span>" + esc(t) + "</span>";
      }
    }
    legend.innerHTML = html;
    const zin = document.createElement("button");
    zin.textContent = "+";
    zin.className = "zbtn";
    zin.title = "Zoom in";
    zin.addEventListener("click", function () { zoomAt(1.35, W / 2, H / 2); });
    const zout = document.createElement("button");
    zout.textContent = "−";
    zout.className = "zbtn";
    zout.title = "Zoom out";
    zout.addEventListener("click", function () { zoomAt(1 / 1.35, W / 2, H / 2); });
    const reset = document.createElement("button");
    reset.textContent = "Reset";
    reset.className = "zbtn";
    reset.addEventListener("click", function () { k = 1; tx = 0; ty = 0; applyTransform(); });
    legend.appendChild(zin);
    legend.appendChild(zout);
    legend.appendChild(reset);
  }

  container.querySelectorAll(".g-node").forEach(function (el) {
    el.addEventListener("mouseenter", function () {
      const e = el.getAttribute("data-e");
      container.querySelectorAll(".g-edge").forEach(function (l) {
        l.classList.toggle("dim", l.getAttribute("data-s") !== e && l.getAttribute("data-t") !== e);
      });
      container.querySelectorAll(".g-node").forEach(function (o) {
        if (o !== el) o.classList.add("dim");
      });
    });
    el.addEventListener("mouseleave", function () {
      container.querySelectorAll(".g-edge, .g-node").forEach(function (o) { o.classList.remove("dim"); });
    });
  });
}

document.getElementById("q").addEventListener("input", render);
document.getElementById("refresh").addEventListener("click", load);
load();
</script>
</body>
</html>`;
}
