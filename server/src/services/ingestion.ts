import type { AiAdapter } from "../adapters/ai";
import type { PrismaClient } from "../db/prisma";
import { enqueueJob } from "./jobQueue";
import { chunkPageText } from "./retrievalScoring";
import {
  extractPagesFromFile,
  type PdfTextExtractor,
} from "./textExtraction";

export const DEFAULT_MAX_FILE_BYTES = 12 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
export const EMBEDDING_BATCH_SIZE = 16;
const MAX_INGESTION_ERROR_LENGTH = 1_000;
const EXPECTED_VECTOR_DIM = 768;

export interface IngestionDeps {
  prisma: PrismaClient;
  ai: AiAdapter;
  fetchFile?: (url: string) => Promise<Buffer>;
  ocrConfidenceThreshold?: number;
  pdfTextExtractor?: PdfTextExtractor;
}

export interface IngestionResult {
  status: "completed" | "skipped";
  pageCount: number;
  chunkCount: number;
  needsReviewCount: number;
}

const vectorColumnCache = new WeakMap<object, boolean>();

function truncateError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message || error.name
      : typeof error === "string"
        ? error
        : String(error);
  const compact = raw.replace(/\s+/g, " ").trim() || "Unknown ingestion error";
  return compact.length > MAX_INGESTION_ERROR_LENGTH
    ? `${compact.slice(0, MAX_INGESTION_ERROR_LENGTH)}...`
    : compact;
}

/**
 * Fetches resource bytes with URL protocol validation, request timeout, and a
 * strict byte cap (12 MB) to protect Render 512 MB RAM environments.
 */
export async function defaultSafeFetch(
  url: string,
  options: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<Buffer> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_FILE_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid resource file URL.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported file URL protocol: ${parsed.protocol}`);
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(parsed.toString(), {
      method: "GET",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Failed to fetch resource file (HTTP ${response.status}).`
      );
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(
          `Resource file exceeds maximum allowed ingestion size (${maxBytes} bytes).`
        );
      }
    }

    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          controller.abort();
          await reader.cancel().catch(() => undefined);
          throw new Error(
            `Resource file exceeds maximum allowed ingestion size (${maxBytes} bytes).`
          );
        }

        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }

      return Buffer.concat(chunks, totalBytes);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes) {
      throw new Error(
        `Resource file exceeds maximum allowed ingestion size (${maxBytes} bytes).`
      );
    }
    return Buffer.from(arrayBuffer);
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function hasPgvectorEmbeddingColumn(
  prisma: PrismaClient
): Promise<boolean> {
  const cached = vectorColumnCache.get(prisma as object);
  if (cached !== undefined) return cached;

  if (typeof prisma.$queryRaw !== "function") {
    vectorColumnCache.set(prisma as object, false);
    return false;
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ exists: number }>>`
      SELECT 1 AS exists
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'chunks'
        AND column_name = 'embedding'
      LIMIT 1
    `;
    const exists = Array.isArray(rows) && rows.length > 0;
    vectorColumnCache.set(prisma as object, exists);
    return exists;
  } catch {
    vectorColumnCache.set(prisma as object, false);
    return false;
  }
}

function toVectorLiteral(values: number[]): string | null {
  if (values.length !== EXPECTED_VECTOR_DIM) return null;
  const sanitized = values.map((n) => (Number.isFinite(n) ? n : 0));
  return `[${sanitized.join(",")}]`;
}

async function embedChunksInBatches(
  ai: AiAdapter,
  texts: string[]
): Promise<Array<number[] | null>> {
  const results: Array<number[] | null> = new Array(texts.length).fill(null);
  if (!ai.isAvailable() || texts.length === 0) {
    return results;
  }

  for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
    const slice = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
    try {
      const vectors = await ai.embedTexts(slice);
      for (let i = 0; i < slice.length; i += 1) {
        const vec = vectors[i];
        if (
          Array.isArray(vec) &&
          vec.length > 0 &&
          vec.every((n) => typeof n === "number" && Number.isFinite(n))
        ) {
          results[start + i] = vec;
        }
      }
    } catch {
      // Embedding failures degrade gracefully so full-text search still succeeds.
    }
  }

  return results;
}

/**
 * Extracts text/OCR pages, chunks them, generates optional embeddings,
 * updates Course.aiContentVersion, and enqueues topic extraction for past exams.
 */
export async function ingestResourceById(
  deps: IngestionDeps,
  resourceId: string
): Promise<IngestionResult> {
  const { prisma, ai } = deps;
  const fetchFile = deps.fetchFile ?? ((url: string) => defaultSafeFetch(url));

  const resource = await prisma.resource.findUnique({
    where: { id: resourceId },
    select: {
      id: true,
      courseId: true,
      fileUrl: true,
      mimeType: true,
      originalFilename: true,
      resourceType: true,
      contentHash: true,
      verificationStatus: true,
    },
  });

  if (!resource || resource.verificationStatus === "taken_down") {
    return {
      status: "skipped",
      pageCount: 0,
      chunkCount: 0,
      needsReviewCount: 0,
    };
  }

  await prisma.resource.update({
    where: { id: resourceId },
    data: {
      ingestionStatus: "processing",
      ingestionError: null,
    },
  });

  try {
    const buffer = await fetchFile(resource.fileUrl);
    const pages = await extractPagesFromFile({
      buffer,
      mimeType: resource.mimeType,
      originalFilename: resource.originalFilename,
      ai,
      ocrConfidenceThreshold: deps.ocrConfidenceThreshold,
      pdfTextExtractor: deps.pdfTextExtractor,
    });

    const pageCount = pages.length;
    let needsReviewCount = 0;

    for (const page of pages) {
      if (page.needsReview) needsReviewCount += 1;
      await prisma.resourcePage.upsert({
        where: {
          resourceId_pageNo: {
            resourceId,
            pageNo: page.pageNo,
          },
        },
        create: {
          resourceId,
          pageNo: page.pageNo,
          text: page.text,
          extractionMethod: page.extractionMethod,
          ocrConfidence: page.ocrConfidence,
          needsReview: page.needsReview,
        },
        update: {
          text: page.text,
          extractionMethod: page.extractionMethod,
          ocrConfidence: page.ocrConfidence,
          needsReview: page.needsReview,
        },
      });
    }

    await prisma.resourcePage.deleteMany({
      where: {
        resourceId,
        pageNo: { gt: pageCount },
      },
    });

    const chunkInputs: Array<{
      pageNo: number;
      chunkIndex: number;
      text: string;
    }> = [];

    for (const page of pages) {
      const pageChunks = chunkPageText(page.text);
      for (let idx = 0; idx < pageChunks.length; idx += 1) {
        chunkInputs.push({
          pageNo: page.pageNo,
          chunkIndex: idx,
          text: pageChunks[idx],
        });
      }
    }

    const embeddings = await embedChunksInBatches(
      ai,
      chunkInputs.map((chunk) => chunk.text)
    );
    const canWriteVector =
      embeddings.some((vec) => vec !== null && vec.length === EXPECTED_VECTOR_DIM) &&
      (await hasPgvectorEmbeddingColumn(prisma));

    const keptChunkIds: string[] = [];

    for (let i = 0; i < chunkInputs.length; i += 1) {
      const chunk = chunkInputs[i];
      const embedding = embeddings[i];
      const embeddingFloats = embedding ?? [];

      const saved = await prisma.chunk.upsert({
        where: {
          resourceId_pageNo_chunkIndex: {
            resourceId,
            pageNo: chunk.pageNo,
            chunkIndex: chunk.chunkIndex,
          },
        },
        create: {
          resourceId,
          courseId: resource.courseId,
          pageNo: chunk.pageNo,
          chunkIndex: chunk.chunkIndex,
          text: chunk.text,
          embeddingFloats,
        },
        update: {
          courseId: resource.courseId,
          text: chunk.text,
          embeddingFloats,
        },
        select: { id: true },
      });

      keptChunkIds.push(saved.id);

      if (canWriteVector && embedding && typeof prisma.$executeRaw === "function") {
        const vectorLiteral = toVectorLiteral(embedding);
        if (vectorLiteral) {
          try {
            await prisma.$executeRaw`
              UPDATE chunks
              SET embedding = ${vectorLiteral}::vector(768)
              WHERE id = ${saved.id}::uuid
            `;
          } catch {
            // Keep embeddingFloats even if pgvector cast fails.
          }
        }
      }
    }

    if (keptChunkIds.length > 0) {
      await prisma.chunk.deleteMany({
        where: {
          resourceId,
          id: { notIn: keptChunkIds },
        },
      });
    } else {
      await prisma.chunk.deleteMany({ where: { resourceId } });
    }

    await prisma.resource.update({
      where: { id: resourceId },
      data: {
        ingestionStatus: "completed",
        pageCount,
        indexedAt: new Date(),
        ingestionError: null,
      },
    });

    if (pageCount > 0) {
      await prisma.course.update({
        where: { id: resource.courseId },
        data: {
          aiContentVersion: { increment: 1 },
        },
      });
    }

    const hasNonEmptyPage = pages.some((page) => page.text.trim().length > 0);
    if (resource.resourceType === "past_exam" && hasNonEmptyPage) {
      await enqueueJob(prisma, {
        type: "extract_topics",
        resourceId,
        courseId: resource.courseId,
        idempotencyKey: `extract_topics:${resourceId}:${resource.contentHash ?? "v1"}`,
      });
    }

    return {
      status: "completed",
      pageCount,
      chunkCount: chunkInputs.length,
      needsReviewCount,
    };
  } catch (error) {
    await prisma.resource.update({
      where: { id: resourceId },
      data: {
        ingestionStatus: "failed",
        ingestionError: truncateError(error),
      },
    });
    throw error;
  }
}

/**
 * Generates and persists embeddings for all chunks of a non-taken_down resource
 * in batches, updating the optional pgvector column when present and bumping
 * Course.aiContentVersion if any chunk was embedded.
 */
export async function embedResourceChunks(
  deps: { prisma: PrismaClient; ai: AiAdapter },
  resourceId: string
): Promise<{ embeddedCount: number }> {
  const { prisma, ai } = deps;
  if (!ai.isAvailable()) {
    return { embeddedCount: 0 };
  }

  const resource = await prisma.resource.findUnique({
    where: { id: resourceId },
    select: {
      id: true,
      courseId: true,
      verificationStatus: true,
    },
  });

  if (!resource || resource.verificationStatus === "taken_down") {
    return { embeddedCount: 0 };
  }

  const chunks = await prisma.chunk.findMany({
    where: { resourceId },
    select: { id: true, text: true },
    orderBy: [{ pageNo: "asc" }, { chunkIndex: "asc" }],
  });

  if (chunks.length === 0) {
    return { embeddedCount: 0 };
  }

  const embeddings = await embedChunksInBatches(
    ai,
    chunks.map((chunk) => chunk.text)
  );
  const canWriteVector =
    embeddings.some(
      (vec) => vec !== null && vec.length === EXPECTED_VECTOR_DIM
    ) && (await hasPgvectorEmbeddingColumn(prisma));

  let embeddedCount = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    const embedding = embeddings[i];
    if (!embedding) continue;

    const chunk = chunks[i];
    await prisma.chunk.update({
      where: { id: chunk.id },
      data: { embeddingFloats: embedding },
    });

    if (canWriteVector && typeof prisma.$executeRaw === "function") {
      const vectorLiteral = toVectorLiteral(embedding);
      if (vectorLiteral) {
        try {
          await prisma.$executeRaw`
            UPDATE chunks
            SET embedding = ${vectorLiteral}::vector(768)
            WHERE id = ${chunk.id}::uuid
          `;
        } catch {
          // Keep embeddingFloats even if pgvector cast fails.
        }
      }
    }

    embeddedCount += 1;
  }

  if (embeddedCount > 0) {
    await prisma.course.update({
      where: { id: resource.courseId },
      data: {
        aiContentVersion: { increment: 1 },
      },
    });
  }

  return { embeddedCount };
}
