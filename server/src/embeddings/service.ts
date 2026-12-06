import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { AppError } from "../utils/app-error";
import { env } from "../utils/env";

const chunkSize = 500;
const chunkOverlap = 50;
const embeddingDimensions = 768;
const embeddingModel = "gemini-embedding-001";
const embeddingEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${embeddingModel}:embedContent`;
const embeddingTimeoutMs = 15_000;

export function chunkCode(code: string) {
  if (!code) {
    return [];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < code.length) {
    const end = Math.min(start + chunkSize, code.length);
    chunks.push(code.slice(start, end));

    if (end === code.length) {
      break;
    }

    start = end - chunkOverlap;
  }

  return chunks;
}

export async function embedQuery(content: string) {
  const vector = await requestEmbedding(content);

  if (vector.length !== embeddingDimensions) {
    throw new AppError(`Expected ${embeddingDimensions} embedding values`, 502);
  }

  return vector;
}

export async function embedAndStore(snippetId: string, code: string) {
  const chunks = chunkCode(code);

  if (chunks.length === 0) {
    return;
  }

  const vectors: number[][] = [];

  for (const chunk of chunks) {
    vectors.push(await embedQuery(chunk));
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      DELETE FROM "Embedding" WHERE "snippetId" = ${snippetId}::uuid
    `;

    for (const [index, chunk] of chunks.entries()) {
      await transaction.$executeRaw`
        INSERT INTO "Embedding" (id, "snippetId", content, embedding)
        VALUES (${randomUUID()}::uuid, ${snippetId}::uuid, ${chunk}, ${JSON.stringify(vectors[index])}::vector)
      `;
    }
  });
}

async function requestEmbedding(content: string) {
  if (!env.GEMINI_API_KEY) {
    throw new AppError("Embedding service is not configured", 503);
  }

  let response: Response;

  try {
    response = await fetch(embeddingEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        model: `models/${embeddingModel}`,
        content: {
          parts: [{ text: content }],
        },
        outputDimensionality: embeddingDimensions,
      }),
      signal: AbortSignal.timeout(embeddingTimeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AppError("Embedding service timed out, try again shortly", 504);
    }

    throw new AppError("Embedding service is temporarily unavailable, try again shortly", 503);
  }

  const body = (await response.json().catch(() => null)) as
    | {
        embedding?: {
          values?: number[];
        };
        error?: {
          message?: string;
        };
      }
    | null;

  if (!response.ok) {
    if (response.status === 429) {
      throw new AppError("Too many requests, wait a moment", 429);
    }

    if (response.status >= 500) {
      throw new AppError("Embedding service is temporarily unavailable, try again shortly", 503);
    }

    throw new AppError(body?.error?.message ?? "Unable to generate embedding", 502);
  }

  return body?.embedding?.values ?? [];
}
