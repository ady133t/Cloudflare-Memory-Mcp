import type { Env } from "./env.d";

const EMBEDDING_MODEL = "@cf/baai/bge-m3"; // 1024-dim, multilingual

interface EmbeddingResponse {
  shape?: number[];
  data?: number[][];
}

export async function embedTexts(env: Env, texts: string[]): Promise<number[][]> {
  const res = (await (env.AI.run as (model: string, inputs: Record<string, unknown>) => Promise<EmbeddingResponse>)(
    EMBEDDING_MODEL,
    { text: texts },
  ));
  const data = res?.data;
  if (!data || data.length !== texts.length) {
    throw new Error(`Embedding failed: expected ${texts.length} vectors, got ${data?.length ?? 0}`);
  }
  return data;
}

export async function embedText(env: Env, text: string): Promise<number[]> {
  const [vec] = await embedTexts(env, [text]);
  return vec;
}
