/**
 * Project identity: a stable id derived from the folder root.
 *
 * The same project opened from a different absolute path must resolve to the
 * same id, so we normalize the path and hash it (folder names / structure are
 * not stored in the id; only the hash is used as the namespace / key prefix).
 */

function decodePath(uri: string): string {
  let raw = uri;
  if (uri.startsWith("file://")) {
    try {
      raw = decodeURIComponent(new URL(uri).pathname);
    } catch {
      raw = uri.slice("file://".length);
    }
  } else if (uri.includes("://")) {
    return uri;
  }
  return raw;
}

export function normalizeRootPath(uri: string): string {
  let p = decodePath(uri);
  p = p.replace(/\\/g, "/");
  p = p.replace(/\/+$/, "");
  // Normalize Windows drive prefixes: "/C:/..." -> "c:/..."
  p = p.replace(/^\/?([A-Za-z]):\//, (_m, drive: string) => `${drive.toLowerCase()}:/`);
  return p.toLowerCase();
}

export function displayNameFromRoot(uri: string): string {
  let p = decodePath(uri);
  p = p.replace(/\\/g, "/");
  p = p.replace(/\/+$/, "");
  const segs = p.split("/").filter(Boolean);
  return segs[segs.length - 1] ?? p;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Stable project id from a root uri or plain path.
 * 40 hex chars - well under Vectorize's 64-byte namespace limit.
 */
export async function projectIdFromRoot(uri: string): Promise<string> {
  if (!uri) throw new Error("Empty project root");
  const normalized = normalizeRootPath(uri);
  return (await sha256Hex(normalized)).slice(0, 40);
}
