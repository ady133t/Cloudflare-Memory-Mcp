#!/usr/bin/env node
/**
 * One-time setup: creates the Cloudflare resources this project needs
 * (D1 database, KV namespace, Vectorize index) and patches wrangler.toml
 * with the generated IDs. Requires `npx wrangler login` (or CLOUDFLARE_API_TOKEN)
 * to have been completed first.
 *
 * Usage: npm run setup
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const tomlPath = path.join(root, "wrangler.toml");

function run(cmd) {
  console.log(`\n> ${cmd}`);
  return execSync(cmd, { cwd: root, stdio: "pipe", encoding: "utf8" });
}

function regexMatch(output, patterns) {
  for (const pattern of patterns) {
    const m = output.match(pattern);
    if (m && m[1]) return m[1].trim();
  }
  return undefined;
}

const INDEX_NAME = "memory-vectors";

function patchToml(placeholders) {
  let toml = readFileSync(tomlPath, "utf8");
  for (const [placeholder, value] of Object.entries(placeholders)) {
    if (value && toml.includes(placeholder)) {
      toml = toml.replaceAll(placeholder, value);
    }
  }
  writeFileSync(tomlPath, toml);
  console.log("\nPatched wrangler.toml with resource IDs.");
}

console.log("Setting up Cloudflare resources for cloudflare-memory-mcp...\n");

// 1. D1 database
const d1Out = run("npx wrangler d1 create memory");
const d1Id = regexMatch(d1Out, [
  /database_id\s*=\s*"([^"]+)"/,
  /database_id:\s*([^\s]+)/,
]);
if (!d1Id) {
  console.error("Could not parse D1 database id from output:\n" + d1Out);
  process.exit(1);
}

// 2. KV namespace
const kvOut = run('npx wrangler kv namespace create "MEMORY_KV"');
const kvId = regexMatch(kvOut, [
  /id\s*:\s*"([^"]+)"/,
  /id\s*=\s*"([^"]+)"/,
  /id\s*[:=]\s*([A-Za-z0-9_-]{10,})/,
  /with id\s+"([^"]+)"/,
]);
if (!kvId) {
  console.error("Could not parse KV namespace id from output:\n" + kvOut);
  process.exit(1);
}

// 3. Vectorize index (1024 dims to match Workers AI @cf/baai/bge-m3)
try {
  const vecOut = run(
    `npx wrangler vectorize create ${INDEX_NAME} --dimensions=1024 --metric=cosine`,
  );
  console.log(vecOut);
} catch (e) {
  const msg = String(e.stderr || e.message || e);
  if (msg.includes("already exists")) {
    console.log(`Index ${INDEX_NAME} already exists.`);
  } else {
    console.error("Failed to create Vectorize index:\n" + msg);
    process.exit(1);
  }
}

// 4. Enable a metadata index on `type` for filtered vector queries (best-effort)
try {
  const metaOut = run(
    `npx wrangler vectorize create-metadata-index ${INDEX_NAME} --propertyName type --type string`,
  );
  console.log(metaOut);
} catch {
  console.log("(metadata index on `type` not created - filtering by type in query_memory will fall back gracefully)");
}

patchToml({
  D1_DATABASE_ID_PLACEHOLDER: d1Id,
  KV_NAMESPACE_ID_PLACEHOLDER: kvId,
});

console.log(`
Setup complete.

Next steps:
  1. npx wrangler login                          # if you have not already
  2. npm run db:migrate:remote                   # apply the D1 schema
  3. npm run deploy                              # deploy the Worker
  4. Add your MEMORY_AUTH_TOKEN secret:
       npx wrangler secret put MEMORY_AUTH_TOKEN

Your MCP endpoint will be: https://cloudflare-memory-mcp.<your-subdomain>.workers.dev/mcp
Your project dashboard will be: https://cloudflare-memory-mcp.<your-subdomain>.workers.dev/
`);
