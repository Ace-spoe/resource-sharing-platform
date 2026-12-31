import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import {
  createDisabledAiAdapter,
  type AiAdapter,
  type AiAnswerResult,
  type AiExtractedQuestion,
  type AiImageInput,
  type AiMetadataSuggestion,
  type AiMetadataSuggestionInput,
  type AiOcrResult,
} from "../src/adapters/ai";
import type { PrismaClient } from "../src/db/prisma";
import errorHandler from "../src/middleware/errorHandler";
import {
  createSearchRouter,
  type PageSearchRow,
} from "../src/routes/search.routes";
import {
  embedResourceChunks,
  ingestResourceById,
} from "../src/services/ingestion";
import { createSmartUploadRouter } from "../src/services/smartUpload";
import { extractPagesFromFile } from "../src/services/textExtraction";

const TEST_SECRET = "t3-extraction-search-suggest-secret";

const ID = {
  deptCs: "11111111-1111-4111-8111-111111111111",
  deptMath: "11111111-1111-4111-8111-222222222222",
  courseCs: "22222222-2222-4222-8222-111111111111",
  courseMath: "22222222-2222-4222-8222-222222222222",
  userVerified: "33333333-3333-4333-8333-111111111111",
  userUnverified: "33333333-3333-4333-8333-222222222222",
  resExam: "44444444-4444-4444-8444-111111111111",
  resNotes: "44444444-4444-4444-8444-222222222222",
  resTakenDown: "44444444-4444-4444-8444-333333333333",
} as const;

function makeToken(userId: string, role: "student" | "moderator" | "admin" = "student"): string {
  return jwt.sign({ id: userId, role }, TEST_SECRET, {
    algorithm: "HS256",
    expiresIn: "1h",
  });
}

function createFakeAi(overrides: {
  available?: boolean;
  ocr?: (input: AiImageInput) => Promise<AiOcrResult>;
  embed?: (texts: string[]) => Promise<number[][]>;
  suggest?: (input: AiMetadataSuggestionInput) => Promise<AiMetadataSuggestion>;
} = {}): AiAdapter {
  const available = overrides.available ?? true;
  return {
    name: "fake-ai",
    isAvailable: () => available,
    extractTextFromImage: async (input) => {
      if (overrides.ocr) return overrides.ocr(input);
      return {
        text: `OCR extracted text for page ${input.pageNo} covering eigenvalues and linear independence.`,
        confidence: 0.92,
      };
    },
    embedTexts: async (texts) => {
      if (overrides.embed) return overrides.embed(texts);
      return texts.map((_, idx) =>
        Array.from({ length: 768 }, (__, dim) =>
          dim === idx % 768 ? 0.5 : 0.01
        )
      );
    },
    suggestResourceMetadata: async (input) => {
      if (overrides.suggest) return overrides.suggest(input);
      return {
        title: "CS201 Midterm Exam 2024",
        courseId: ID.courseCs,
        academicYear: "2024",
        semester: "semester_1",
        resourceType: "past_exam",
        examType: "midterm",
        tags: ["algorithms", "graphs", "sorting", "trees", "heaps", "extra-tag"],
      };
    },
    extractExamQuestions: async (): Promise<AiExtractedQuestion[]> => [],
    answerWithCitations: async (): Promise<AiAnswerResult> => ({
      answer: "",
      citedIndices: [],
      refused: true,
    }),
  };
}

interface ResourceRow {
  id: string;
  title: string;
  courseId: string;
  fileUrl: string;
  mimeType: string | null;
  originalFilename: string | null;
  resourceType: "past_exam" | "notes" | "slides" | "other";
  academicYear: string | null;
  semester: "semester_1" | "semester_2" | "summer" | null;
  examType: "midterm" | "final" | "quiz" | "assignment" | "other" | null;
  contentHash: string | null;
  verificationStatus: "unverified" | "verified" | "taken_down";
  pageCount: number | null;
  ingestionStatus: string;
  ingestionError: string | null;
  indexedAt: Date | null;
}

interface PageRow {
  id: string;
  resourceId: string;
  pageNo: number;
  text: string;
  extractionMethod: string;
  ocrConfidence: number | null;
  needsReview: boolean;
}

interface ChunkRow {
  id: string;
  resourceId: string;
  courseId: string;
  pageNo: number;
  chunkIndex: number;
  text: string;
  embeddingFloats: number[];
}

interface JobRow {
  id: string;
  type: "ingest_resource" | "extract_topics" | "embed_resource";
  resourceId: string | null;
  courseId: string | null;
  status: "pending" | "running" | "completed" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  payload: unknown;
  idempotencyKey: string | null;
  lockedAt: Date | null;
  runAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

function createFakeDb(options: { hasVectorColumn?: boolean } = {}) {
  const departments = new Map<string, { id: string; name: string; slug: string }>([
    [ID.deptCs, { id: ID.deptCs, name: "Computer Science", slug: "cs" }],
    [ID.deptMath, { id: ID.deptMath, name: "Mathematics", slug: "math" }],
  ]);
  const courseDepartments = [
    { courseId: ID.courseCs, departmentId: ID.deptCs },
    { courseId: ID.courseMath, departmentId: ID.deptMath },
  ];
  const courses = new Map<
    string,
    { id: string; code: string; title: string; aiContentVersion: number }
  >([
    [
      ID.courseCs,
      {
        id: ID.courseCs,
        code: "CS201",
        title: "Data Structures & Algorithms",
        aiContentVersion: 1,
      },
    ],
    [
      ID.courseMath,
      {
        id: ID.courseMath,
        code: "MATH101",
        title: "Linear Algebra",
        aiContentVersion: 1,
      },
    ],
  ]);
  const users = new Map<
    string,
    {
      id: string;
      role: string;
      emailVerifiedAt: Date | null;
      isAlumnus: boolean;
    }
  >([
    [
      ID.userVerified,
      {
        id: ID.userVerified,
        role: "student",
        emailVerifiedAt: new Date("2025-01-01T00:00:00Z"),
        isAlumnus: false,
      },
    ],
    [
      ID.userUnverified,
      {
        id: ID.userUnverified,
        role: "student",
        emailVerifiedAt: null,
        isAlumnus: false,
      },
    ],
  ]);
  const resources = new Map<string, ResourceRow>([
    [
      ID.resExam,
      {
        id: ID.resExam,
        title: "CS201 Midterm 2024",
        courseId: ID.courseCs,
        fileUrl: "https://example.com/cs201-midterm.pdf",
        mimeType: "application/pdf",
        originalFilename: "cs201-midterm.pdf",
        resourceType: "past_exam",
        academicYear: "2024",
        semester: "semester_1",
        examType: "midterm",
        contentHash: "hash-exam-1",
        verificationStatus: "verified",
        pageCount: null,
        ingestionStatus: "pending",
        ingestionError: null,
        indexedAt: null,
      },
    ],
    [
      ID.resNotes,
      {
        id: ID.resNotes,
        title: "MATH101 Lecture Notes",
        courseId: ID.courseMath,
        fileUrl: "https://example.com/math101-notes.pdf",
        mimeType: "application/pdf",
        originalFilename: "math101-notes.pdf",
        resourceType: "notes",
        academicYear: "2024",
        semester: "semester_2",
        examType: null,
        contentHash: "hash-notes-1",
        verificationStatus: "unverified",
        pageCount: null,
        ingestionStatus: "pending",
        ingestionError: null,
        indexedAt: null,
      },
    ],
    [
      ID.resTakenDown,
      {
        id: ID.resTakenDown,
        title: "Removed Exam",
        courseId: ID.courseCs,
        fileUrl: "https://example.com/removed.pdf",
        mimeType: "application/pdf",
        originalFilename: "removed.pdf",
        resourceType: "past_exam",
        academicYear: "2023",
        semester: "semester_1",
        examType: "final",
        contentHash: "hash-removed-1",
        verificationStatus: "taken_down",
        pageCount: null,
        ingestionStatus: "pending",
        ingestionError: null,
        indexedAt: null,
      },
    ],
  ]);
  const pages = new Map<string, PageRow>();
  const chunks = new Map<string, ChunkRow>();
  const jobs = new Map<string, JobRow>();
  const aiUsage = new Map<
    string,
    { userId: string; day: string; feature: string; count: number }
  >();
  const executeRawCalls: unknown[] = [];

  let nextId = 1;
  const genId = (prefix: string) => `${prefix}-${nextId++}`;
  const pageKey = (resourceId: string, pageNo: number) =>
    `${resourceId}::${pageNo}`;
  const chunkKey = (resourceId: string, pageNo: number, chunkIndex: number) =>
    `${resourceId}::${pageNo}::${chunkIndex}`;
  const usageKey = (userId: string, day: string, feature: string) =>
    `${userId}::${day}::${feature}`;

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        users.get(where.id) ?? null,
    },
    course: {
      findMany: async () => Array.from(courses.values()),
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { aiContentVersion: { increment: number } };
      }) => {
        const course = courses.get(where.id);
        if (!course) throw new Error("Course not found");
        course.aiContentVersion += data.aiContentVersion.increment;
        return { ...course };
      },
    },
    resource: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        resources.get(where.id) ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<ResourceRow>;
      }) => {
        const res = resources.get(where.id);
        if (!res) throw new Error("Resource not found");
        Object.assign(res, data);
        return { ...res };
      },
    },
    resourcePage: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { resourceId_pageNo: { resourceId: string; pageNo: number } };
        create: Omit<PageRow, "id">;
        update: Partial<PageRow>;
      }) => {
        const key = pageKey(
          where.resourceId_pageNo.resourceId,
          where.resourceId_pageNo.pageNo
        );
        const existing = pages.get(key);
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const created: PageRow = { id: genId("page"), ...create };
        pages.set(key, created);
        return { ...created };
      },
      deleteMany: async ({
        where,
      }: {
        where: { resourceId: string; pageNo: { gt: number } };
      }) => {
        let count = 0;
        for (const [key, row] of pages) {
          if (row.resourceId === where.resourceId && row.pageNo > where.pageNo.gt) {
            pages.delete(key);
            count += 1;
          }
        }
        return { count };
      },
      findMany: async ({
        where,
      }: {
        where?: {
          resource?: {
            verificationStatus?: { not?: string };
            course?: {
              id?: string;
              code?: { equals: string; mode?: string };
              departments?: {
                some: {
                  departmentId?: string;
                  department?: { slug: { equals: string; mode?: string } };
                };
              };
            };
          };
        };
      }) => {
        const result = [];
        for (const page of pages.values()) {
          const res = resources.get(page.resourceId);
          if (!res) continue;
          const notStatus = where?.resource?.verificationStatus?.not;
          if (notStatus && res.verificationStatus === notStatus) continue;
          const course = courses.get(res.courseId);
          if (!course) continue;
          const courseWhere = where?.resource?.course;
          if (courseWhere?.id && course.id !== courseWhere.id) continue;
          if (
            courseWhere?.code &&
            course.code.toLowerCase() !== courseWhere.code.equals.toLowerCase()
          ) {
            continue;
          }
          if (courseWhere?.departments?.some) {
            const deptFilter = courseWhere.departments.some;
            const matches = courseDepartments.some((link) => {
              if (link.courseId !== course.id) return false;
              if (deptFilter.departmentId) {
                return link.departmentId === deptFilter.departmentId;
              }
              if (deptFilter.department?.slug) {
                const dept = departments.get(link.departmentId);
                return (
                  dept?.slug.toLowerCase() ===
                  deptFilter.department.slug.equals.toLowerCase()
                );
              }
              return true;
            });
            if (!matches) continue;
          }
          result.push({
            ...page,
            resource: {
              ...res,
              course: { id: course.id, code: course.code, title: course.title },
            },
          });
        }
        return result;
      },
    },
    chunk: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: {
          resourceId_pageNo_chunkIndex: {
            resourceId: string;
            pageNo: number;
            chunkIndex: number;
          };
        };
        create: Omit<ChunkRow, "id">;
        update: Partial<ChunkRow>;
      }) => {
        const key = chunkKey(
          where.resourceId_pageNo_chunkIndex.resourceId,
          where.resourceId_pageNo_chunkIndex.pageNo,
          where.resourceId_pageNo_chunkIndex.chunkIndex
        );
        const existing = chunks.get(key);
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const created: ChunkRow = { id: genId("chunk"), ...create };
        chunks.set(key, created);
        return { ...created };
      },
      deleteMany: async ({
        where,
      }: {
        where: { resourceId: string; id?: { notIn: string[] } };
      }) => {
        let count = 0;
        const keep = where.id?.notIn ? new Set(where.id.notIn) : null;
        for (const [key, row] of chunks) {
          if (row.resourceId !== where.resourceId) continue;
          if (!keep || !keep.has(row.id)) {
            chunks.delete(key);
            count += 1;
          }
        }
        return { count };
      },
      findMany: async ({
        where,
      }: {
        where?: { resourceId?: string };
      }) => {
        const result: ChunkRow[] = [];
        for (const row of chunks.values()) {
          if (where?.resourceId && row.resourceId !== where.resourceId) {
            continue;
          }
          result.push({ ...row });
        }
        result.sort((a, b) => {
          if (a.pageNo !== b.pageNo) return a.pageNo - b.pageNo;
          return a.chunkIndex - b.chunkIndex;
        });
        return result;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<ChunkRow>;
      }) => {
        for (const row of chunks.values()) {
          if (row.id === where.id) {
            Object.assign(row, data);
            return { ...row };
          }
        }
        throw new Error(`Chunk ${where.id} not found`);
      },
    },
    job: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; idempotencyKey?: string };
      }) => {
        if (where.id) return jobs.get(where.id) ?? null;
        if (where.idempotencyKey) {
          for (const j of jobs.values()) {
            if (j.idempotencyKey === where.idempotencyKey) return j;
          }
        }
        return null;
      },
      create: async ({ data }: { data: Partial<JobRow> & { type: JobRow["type"]; maxAttempts: number; runAfter: Date } }) => {
        const now = new Date();
        const created: JobRow = {
          id: genId("job"),
          type: data.type,
          resourceId: data.resourceId ?? null,
          courseId: data.courseId ?? null,
          status: "pending",
          attempts: 0,
          maxAttempts: data.maxAttempts,
          lastError: null,
          payload: data.payload ?? null,
          idempotencyKey: data.idempotencyKey ?? null,
          lockedAt: null,
          runAfter: data.runAfter,
          createdAt: now,
          updatedAt: now,
        };
        jobs.set(created.id, created);
        return { ...created };
      },
    },
    aiUsage: {
      upsert: async ({
        where,
        create,
      }: {
        where: {
          userId_day_feature: { userId: string; day: string; feature: string };
        };
        create: { userId: string; day: string; feature: string; count: number };
      }) => {
        const { userId, day, feature } = where.userId_day_feature;
        const key = usageKey(userId, day, feature);
        const existing = aiUsage.get(key);
        if (existing) return { ...existing };
        const created = { ...create };
        aiUsage.set(key, created);
        return { ...created };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          userId: string;
          day: string;
          feature: string;
          count: { lt: number } | { gt: number };
        };
        data: { count: { increment: number } | { decrement: number } };
      }) => {
        const key = usageKey(where.userId, where.day, where.feature);
        const existing = aiUsage.get(key);
        if (!existing) {
          return { count: 0 };
        }
        if ("lt" in where.count && existing.count >= where.count.lt) {
          return { count: 0 };
        }
        if ("gt" in where.count && existing.count <= where.count.gt) {
          return { count: 0 };
        }
        if ("increment" in data.count) {
          existing.count += data.count.increment;
        } else {
          existing.count -= data.count.decrement;
        }
        return { count: 1 };
      },
      findUnique: async ({
        where,
      }: {
        where: {
          userId_day_feature: { userId: string; day: string; feature: string };
        };
      }) => {
        const { userId, day, feature } = where.userId_day_feature;
        const existing = aiUsage.get(usageKey(userId, day, feature));
        return existing ? { ...existing } : null;
      },
    },
    $executeRaw: async (...args: unknown[]) => {
      executeRawCalls.push(args);
      return 1;
    },
    ...(options.hasVectorColumn !== undefined
      ? {
          $queryRaw: async () =>
            options.hasVectorColumn ? [{ exists: 1 }] : [],
        }
      : {}),
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    courses,
    resources,
    pages,
    chunks,
    jobs,
    aiUsage,
    executeRawCalls,
  };
}

async function withServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  setup(app);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe("textExtraction", () => {
  it("extracts native PDF pages without OCR and runs at most one OCR call for multiple low-text pages", async () => {
    const ocrCalls: number[] = [];
    const ai = createFakeAi({
      ocr: async ({ pageNo }) => {
        ocrCalls.push(pageNo);
        return { text: "Combined scanned diagram labels and proof.", confidence: 0.91 };
      },
    });

    const pages = await extractPagesFromFile({
      buffer: Buffer.from("%PDF-fake"),
      mimeType: "application/pdf",
      originalFilename: "lecture.pdf",
      ai,
      ocrConfidenceThreshold: 0.7,
      pdfTextExtractor: async () => [
        "Binary search trees maintain left < root < right ordering across all nodes in the tree.",
        "   short scan   ",
        "",
      ],
    });

    assert.equal(pages.length, 3);
    assert.deepEqual(ocrCalls, [2]);

    assert.equal(pages[0].extractionMethod, "text");
    assert.equal(pages[0].ocrConfidence, null);
    assert.equal(pages[0].needsReview, false);

    assert.equal(pages[1].extractionMethod, "ocr");
    assert.equal(pages[1].text, "Combined scanned diagram labels and proof.");
    assert.equal(pages[1].ocrConfidence, 0.91);
    assert.equal(pages[1].needsReview, true);

    assert.equal(pages[2].extractionMethod, "ocr");
    assert.equal(pages[2].text, "");
    assert.equal(pages[2].ocrConfidence, 0.91);
    assert.equal(pages[2].needsReview, true);
  });

  it("triggers only 1 OCR request for a 5-page scanned PDF and marks all low-text pages needsReview", async () => {
    const ocrCalls: number[] = [];
    const ai = createFakeAi({
      ocr: async ({ pageNo }) => {
        ocrCalls.push(pageNo);
        return {
          text: "Full combined OCR output across scanned pages.",
          confidence: 0.95,
        };
      },
    });

    const pages = await extractPagesFromFile({
      buffer: Buffer.from("%PDF-5-page-scan"),
      mimeType: "application/pdf",
      originalFilename: "scanned-5-pages.pdf",
      ai,
      ocrConfidenceThreshold: 0.7,
      pdfTextExtractor: async () => ["", "  ", "p3", "", ""],
    });

    assert.equal(pages.length, 5);
    assert.equal(ocrCalls.length, 1);
    assert.deepEqual(ocrCalls, [1]);
    assert.equal(pages[0].text, "Full combined OCR output across scanned pages.");
    assert.equal(pages[2].text, "p3");
    for (const page of pages) {
      assert.equal(page.extractionMethod, "ocr");
      assert.equal(page.ocrConfidence, 0.95);
      assert.equal(page.needsReview, true);
    }
  });

  it("maps structured per-page OCR output accurately in 1 call when extractPagesFromPdf is supported", async () => {
    let batchCalls = 0;
    let singleCalls = 0;
    const ai: AiAdapter = {
      ...createFakeAi({
        ocr: async () => {
          singleCalls += 1;
          return { text: "unused", confidence: 0 };
        },
      }),
      extractPagesFromPdf: async ({ pageNumbers }) => {
        batchCalls += 1;
        assert.deepEqual(pageNumbers, [2, 4]);
        return [
          { pageNo: 2, text: "Question 1: Explain deadlocks.", confidence: 0.94 },
          { pageNo: 4, text: "Blurry scan text", confidence: 0.52 },
        ];
      },
    };

    const pages = await extractPagesFromFile({
      buffer: Buffer.from("%PDF-mixed-scan"),
      mimeType: "application/pdf",
      originalFilename: "os-exam.pdf",
      ai,
      ocrConfidenceThreshold: 0.7,
      pdfTextExtractor: async () => [
        "Operating Systems Final Exam 2024/25 with native text layer exceeding minimum chars.",
        "",
        "Native text for page three covering virtual memory and page replacement algorithms.",
        "",
      ],
    });

    assert.equal(batchCalls, 1);
    assert.equal(singleCalls, 0);
    assert.equal(pages[0].extractionMethod, "text");
    assert.equal(pages[0].needsReview, false);
    assert.equal(pages[1].text, "Question 1: Explain deadlocks.");
    assert.equal(pages[1].extractionMethod, "ocr");
    assert.equal(pages[1].ocrConfidence, 0.94);
    assert.equal(pages[1].needsReview, false);
    assert.equal(pages[2].extractionMethod, "text");
    assert.equal(pages[3].text, "Blurry scan text");
    assert.equal(pages[3].extractionMethod, "ocr");
    assert.equal(pages[3].ocrConfidence, 0.52);
    assert.equal(pages[3].needsReview, true);
  });

  it("keeps needsReview false for a single low-text PDF page when OCR confidence meets threshold", async () => {
    const ocrCalls: number[] = [];
    const ai = createFakeAi({
      ocr: async ({ pageNo }) => {
        ocrCalls.push(pageNo);
        return { text: "Clean single scanned page text.", confidence: 0.9 };
      },
    });

    const pages = await extractPagesFromFile({
      buffer: Buffer.from("%PDF-single-scan"),
      mimeType: "application/pdf",
      originalFilename: "mixed.pdf",
      ai,
      ocrConfidenceThreshold: 0.7,
      pdfTextExtractor: async () => [
        "Binary search trees maintain left < root < right ordering across all nodes in the tree.",
        "",
      ],
    });

    assert.deepEqual(ocrCalls, [2]);
    assert.equal(pages[0].needsReview, false);
    assert.equal(pages[1].extractionMethod, "ocr");
    assert.equal(pages[1].text, "Clean single scanned page text.");
    assert.equal(pages[1].needsReview, false);
  });

  it("handles extractor failures, image OCR fallback when AI disabled, and unsupported formats", async () => {
    const disabled = createDisabledAiAdapter();

    const emptyOnError = await extractPagesFromFile({
      buffer: Buffer.from("corrupt"),
      mimeType: "application/pdf",
      ai: disabled,
      pdfTextExtractor: async () => {
        throw new Error("corrupt pdf");
      },
    });
    assert.deepEqual(emptyOnError, []);

    const ocrFallbackOnThrow = await extractPagesFromFile({
      buffer: Buffer.from("scanned-pdf"),
      mimeType: "application/pdf",
      ai: createFakeAi({
        ocr: async () => {
          throw new Error("OCR quota exceeded");
        },
      }),
      pdfTextExtractor: async () => {
        throw new Error("no text layer");
      },
    });
    assert.equal(ocrFallbackOnThrow.length, 1);
    assert.equal(ocrFallbackOnThrow[0].extractionMethod, "ocr");
    assert.equal(ocrFallbackOnThrow[0].ocrConfidence, 0);
    assert.equal(ocrFallbackOnThrow[0].needsReview, true);

    const imageWhenDisabled = await extractPagesFromFile({
      buffer: Buffer.from("png-bytes"),
      mimeType: "image/png",
      originalFilename: "page1.png",
      ai: disabled,
    });
    assert.deepEqual(imageWhenDisabled, [
      {
        pageNo: 1,
        text: "",
        extractionMethod: "ocr",
        ocrConfidence: 0,
        needsReview: true,
      },
    ]);

    const unsupported = await extractPagesFromFile({
      buffer: Buffer.from("docx"),
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      originalFilename: "notes.docx",
      ai: createFakeAi(),
    });
    assert.deepEqual(unsupported, []);
  });
});

describe("ingestion", () => {
  it("ingests pages idempotently, creates chunks + embeddings, bumps aiContentVersion, and enqueues extract_topics for past_exam", async () => {
    const db = createFakeDb({ hasVectorColumn: true });
    const ai = createFakeAi();
    let extractorCalls = 0;

    const first = await ingestResourceById(
      {
        prisma: db.prisma,
        ai,
        fetchFile: async () => Buffer.from("%PDF-exam"),
        ocrConfidenceThreshold: 0.7,
        pdfTextExtractor: async () => {
          extractorCalls += 1;
          if (extractorCalls === 1) {
            return [
              "Question 1: Explain how Dijkstra's algorithm computes shortest paths in weighted graphs with non-negative edges.",
              "Question 2: Compare merge sort and quick sort time and space complexity across best, average, and worst cases.",
              "tiny scan",
            ];
          }
          return [
            "Question 1: Updated Dijkstra explanation covering priority queues and edge relaxation steps.",
          ];
        },
      },
      ID.resExam
    );

    assert.equal(first.status, "completed");
    assert.equal(first.pageCount, 3);
    assert.equal(first.chunkCount, 3);
    assert.equal(db.pages.size, 3);
    assert.equal(db.chunks.size, 3);
    assert.equal(db.courses.get(ID.courseCs)?.aiContentVersion, 2);
    assert.equal(db.resources.get(ID.resExam)?.ingestionStatus, "completed");
    assert.equal(db.resources.get(ID.resExam)?.pageCount, 3);
    assert.ok(db.resources.get(ID.resExam)?.indexedAt instanceof Date);
    assert.equal(db.executeRawCalls.length, 3);

    const extractJobs = Array.from(db.jobs.values()).filter(
      (j) => j.type === "extract_topics"
    );
    assert.equal(extractJobs.length, 1);
    assert.equal(
      extractJobs[0].idempotencyKey,
      `extract_topics:${ID.resExam}:hash-exam-1`
    );

    // Re-ingest with fewer pages — stale pages and chunks must be pruned, job not duplicated.
    const second = await ingestResourceById(
      {
        prisma: db.prisma,
        ai,
        fetchFile: async () => Buffer.from("%PDF-exam-v2"),
        pdfTextExtractor: async () => [
          "Question 1: Updated Dijkstra explanation covering priority queues and edge relaxation steps.",
        ],
      },
      ID.resExam
    );

    assert.equal(second.status, "completed");
    assert.equal(second.pageCount, 1);
    assert.equal(db.pages.size, 1);
    assert.equal(db.chunks.size, 1);
    assert.equal(db.courses.get(ID.courseCs)?.aiContentVersion, 3);
    assert.equal(
      Array.from(db.jobs.values()).filter((j) => j.type === "extract_topics").length,
      1
    );
  });

  it("does not enqueue extract_topics for notes, skips taken_down, and records failed status on error", async () => {
    const db = createFakeDb({ hasVectorColumn: false });
    const ai = createDisabledAiAdapter();

    const notesResult = await ingestResourceById(
      {
        prisma: db.prisma,
        ai,
        fetchFile: async () => Buffer.from("%PDF-notes"),
        pdfTextExtractor: async () => [
          "Vector spaces, subspaces, linear combinations, span, and basis theorem proofs.",
        ],
      },
      ID.resNotes
    );
    assert.equal(notesResult.status, "completed");
    assert.equal(db.jobs.size, 0);
    assert.equal(db.executeRawCalls.length, 0);

    let fetchCalled = false;
    const skipped = await ingestResourceById(
      {
        prisma: db.prisma,
        ai,
        fetchFile: async () => {
          fetchCalled = true;
          return Buffer.from("never");
        },
      },
      ID.resTakenDown
    );
    assert.equal(skipped.status, "skipped");
    assert.equal(fetchCalled, false);

    await assert.rejects(
      () =>
        ingestResourceById(
          {
            prisma: db.prisma,
            ai,
            fetchFile: async () => {
              throw new Error(`Network failure: ${"x".repeat(1200)}`);
            },
          },
          ID.resNotes
        ),
      /Network failure/
    );
    const failedResource = db.resources.get(ID.resNotes);
    assert.equal(failedResource?.ingestionStatus, "failed");
    assert.ok(failedResource?.ingestionError);
    assert.ok((failedResource?.ingestionError?.length ?? 0) <= 1003);
  });

  it("does not bump Course.aiContentVersion when unsupported files return no pages", async () => {
    const db = createFakeDb({ hasVectorColumn: false });
    const res = db.resources.get(ID.resNotes)!;
    res.mimeType =
      "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    res.originalFilename = "slides.pptx";
    const versionBefore = db.courses.get(ID.courseMath)!.aiContentVersion;

    const result = await ingestResourceById(
      {
        prisma: db.prisma,
        ai: createFakeAi(),
        fetchFile: async () => Buffer.from("pptx-bytes"),
      },
      ID.resNotes
    );

    assert.equal(result.status, "completed");
    assert.equal(result.pageCount, 0);
    assert.equal(db.courses.get(ID.courseMath)?.aiContentVersion, versionBefore);
  });

  it("embeds existing resource chunks via embedResourceChunks, updates vector column, skips taken_down, and bumps aiContentVersion", async () => {
    const db = createFakeDb({ hasVectorColumn: true });
    // First ingest with AI disabled so chunks exist with empty embeddings.
    await ingestResourceById(
      {
        prisma: db.prisma,
        ai: createDisabledAiAdapter(),
        fetchFile: async () => Buffer.from("%PDF-exam"),
        pdfTextExtractor: async () => [
          "Page one covers red-black trees, rotations, invariants, and logarithmic lookup time.",
          "Page two covers dynamic programming memoization, optimal substructure, and overlapping subproblems.",
        ],
      },
      ID.resExam
    );
    assert.equal(db.chunks.size, 2);
    for (const chunk of db.chunks.values()) {
      assert.equal(chunk.embeddingFloats.length, 0);
    }
    const versionBeforeEmbed = db.courses.get(ID.courseCs)!.aiContentVersion;

    // Seed a chunk for taken_down resource to ensure it is skipped.
    db.chunks.set("down-chunk", {
      id: "chunk-down",
      resourceId: ID.resTakenDown,
      courseId: ID.courseCs,
      pageNo: 1,
      chunkIndex: 0,
      text: "Taken down text",
      embeddingFloats: [],
    });

    const skipped = await embedResourceChunks(
      { prisma: db.prisma, ai: createFakeAi() },
      ID.resTakenDown
    );
    assert.deepEqual(skipped, { embeddedCount: 0 });
    assert.equal(db.courses.get(ID.courseCs)?.aiContentVersion, versionBeforeEmbed);

    const embedded = await embedResourceChunks(
      { prisma: db.prisma, ai: createFakeAi() },
      ID.resExam
    );
    assert.deepEqual(embedded, { embeddedCount: 2 });
    assert.equal(db.courses.get(ID.courseCs)?.aiContentVersion, versionBeforeEmbed + 1);
    assert.equal(db.executeRawCalls.length, 2);

    for (const chunk of db.chunks.values()) {
      if (chunk.resourceId === ID.resExam) {
        assert.equal(chunk.embeddingFloats.length, 768);
      }
    }
  });
});

describe("GET /api/search", () => {
  it("validates query params, excludes taken_down, filters by course/department, and emits XSS-safe plain-text highlights", async () => {
    const db = createFakeDb();
    // Seed pages directly (including a taken_down resource page).
    db.pages.set("p1", {
      id: "p1",
      resourceId: ID.resExam,
      pageNo: 4,
      text: 'Note <script>alert(1)</script> shows deadlock prevention requires breaking circular wait.',
      extractionMethod: "text",
      ocrConfidence: null,
      needsReview: false,
    });
    db.pages.set("p2", {
      id: "p2",
      resourceId: ID.resNotes,
      pageNo: 2,
      text: "Eigenvalues and eigenvectors satisfy Av = lambda v in linear algebra.",
      extractionMethod: "text",
      ocrConfidence: null,
      needsReview: false,
    });
    db.pages.set("p3", {
      id: "p3",
      resourceId: ID.resTakenDown,
      pageNo: 1,
      text: "Secret taken_down deadlock explanation that must never appear.",
      extractionMethod: "text",
      ocrConfidence: null,
      needsReview: false,
    });

    await withServer(
      (app) => {
        app.use("/api/search", createSearchRouter({ prisma: db.prisma }));
      },
      async (baseUrl) => {
        // Validation errors
        const missing = await fetch(`${baseUrl}/api/search`);
        assert.equal(missing.status, 400);

        const blank = await fetch(`${baseUrl}/api/search?q=%20%20`);
        assert.equal(blank.status, 400);

        const tooLong = await fetch(
          `${baseUrl}/api/search?q=${"a".repeat(201)}`
        );
        assert.equal(tooLong.status, 400);

        // Search excludes taken_down and returns exact pageNo + safe highlights
        const res = await fetch(`${baseUrl}/api/search?q=deadlock`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          success: boolean;
          data: {
            query: string;
            total: number;
            items: Array<{
              resourceId: string;
              pageNo: number;
              snippet: string;
              highlights: Array<{ text: string; match: boolean }>;
            }>;
          };
        };
        assert.equal(body.success, true);
        assert.equal(body.data.total, 1);
        assert.equal(body.data.items[0].resourceId, ID.resExam);
        assert.equal(body.data.items[0].pageNo, 4);
        assert.ok(!body.data.items[0].snippet.includes("<mark"));
        assert.equal(
          body.data.items[0].highlights.map((h) => h.text).join(""),
          body.data.items[0].snippet
        );
        assert.ok(
          body.data.items[0].highlights.some(
            (h) => h.match && h.text.toLowerCase().includes("deadlock")
          )
        );

        // Filter by course code and department slug
        const byCourse = await fetch(
          `${baseUrl}/api/search?q=eigenvalues&course=MATH101`
        );
        const byCourseBody = (await byCourse.json()) as typeof body;
        assert.equal(byCourseBody.data.total, 1);
        assert.equal(byCourseBody.data.items[0].resourceId, ID.resNotes);

        const byWrongDept = await fetch(
          `${baseUrl}/api/search?q=eigenvalues&department=cs`
        );
        const byWrongDeptBody = (await byWrongDept.json()) as typeof body;
        assert.equal(byWrongDeptBody.data.total, 0);

        const byDept = await fetch(
          `${baseUrl}/api/search?q=deadlock&department=cs`
        );
        const byDeptBody = (await byDept.json()) as typeof body;
        assert.equal(byDeptBody.data.total, 1);
      }
    );

    // Also verify defense-in-depth exclusion when pageSearchFn returns a taken_down row.
    const leakyRows: PageSearchRow[] = [
      {
        resourceId: ID.resTakenDown,
        title: "Taken Down",
        courseId: ID.courseCs,
        courseCode: "CS201",
        courseTitle: "DSA",
        resourceType: "past_exam",
        academicYear: "2024",
        semester: "semester_1",
        examType: "midterm",
        verificationStatus: "taken_down",
        pageNo: 1,
        ocrConfidence: null,
        needsReview: false,
        text: "deadlock leak",
        rank: 1,
      },
    ];

    await withServer(
      (app) => {
        app.use(
          "/api/search",
          createSearchRouter({
            prisma: db.prisma,
            pageSearchFn: async () => leakyRows,
          })
        );
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/search?q=deadlock`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as { data: { total: number } };
        assert.equal(body.data.total, 0);
      }
    );
  });
});

describe("POST /api/resources/suggest", () => {
  function buildPdfForm(
    filename = "CS201_midterm.pdf",
    noPiiConfirmed: string | null = "true"
  ): FormData {
    const form = new FormData();
    form.append(
      "file",
      new Blob(["%PDF-1.4 fake"], { type: "application/pdf" }),
      filename
    );
    if (noPiiConfirmed !== null) {
      form.append("noPiiConfirmed", noPiiConfirmed);
    }
    return form;
  }

  it("enforces auth + verification, suggests valid course capped at 5 tags, and falls back on quota/unavailable/error", async () => {
    const db = createFakeDb();
    let capturedInput: AiMetadataSuggestionInput | null = null;
    const ai = createFakeAi({
      suggest: async (input) => {
        capturedInput = input;
        return {
          title: "CS201 Midterm Exam 2024",
          courseId: ID.courseCs,
          academicYear: "2024",
          semester: "semester_1",
          resourceType: "past_exam",
          examType: "midterm",
          tags: ["graphs", "trees", "sorting", "heaps", "dijkstra", "overflow-6"],
        };
      },
    });

    await withServer(
      (app) => {
        app.use(
          "/api/resources",
          createSmartUploadRouter({
            prisma: db.prisma,
            ai,
            jwtSecret: TEST_SECRET,
            dailyLimit: 2,
            pdfTextExtractor: async () => [
              "Student email: alice@university.edu ID: UGR/1234/15 Midterm Exam Graphs and Trees.",
            ],
          })
        );
      },
      async (baseUrl) => {
        // 401 unauthenticated
        const unauth = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          body: buildPdfForm(),
        });
        assert.equal(unauth.status, 401);

        // 403 unverified
        const unverified = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${makeToken(ID.userUnverified)}`,
          },
          body: buildPdfForm(),
        });
        assert.equal(unverified.status, 403);

        // 400 missing file
        const noFile = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${makeToken(ID.userVerified)}`,
          },
        });
        assert.equal(noFile.status, 400);

        // 400 missing or false noPiiConfirmed
        const missingConsent = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${makeToken(ID.userVerified)}`,
          },
          body: buildPdfForm("CS201_midterm.pdf", null),
        });
        assert.equal(missingConsent.status, 400);
        const missingConsentBody = (await missingConsent.json()) as {
          success: boolean;
          message: string;
        };
        assert.equal(
          missingConsentBody.message,
          "Please confirm the file contains no personal data before using smart suggestions."
        );

        const falseConsent = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${makeToken(ID.userVerified)}`,
          },
          body: buildPdfForm("CS201_midterm.pdf", "false"),
        });
        assert.equal(falseConsent.status, 400);

        // 200 valid suggestion, PII scrubbed, tags capped to 5
        const ok = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${makeToken(ID.userVerified)}`,
          },
          body: buildPdfForm(),
        });
        assert.equal(ok.status, 200);
        const okBody = (await ok.json()) as {
          success: boolean;
          data: {
            suggested: boolean;
            courseId: string | null;
            courseCode: string | null;
            tags: string[];
            remainingQuota: number;
          };
        };
        assert.equal(okBody.success, true);
        assert.equal(okBody.data.suggested, true);
        assert.equal(okBody.data.courseId, ID.courseCs);
        assert.equal(okBody.data.courseCode, "CS201");
        assert.equal(okBody.data.tags.length, 5);
        assert.equal(okBody.data.remainingQuota, 1);
        assert.ok(capturedInput);
        assert.ok(!capturedInput.textSample.includes("alice@university.edu"));
        assert.ok(!capturedInput.textSample.includes("UGR/1234/15"));

        // Consume second quota slot, then hit quota_exceeded on third call
        await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        const exhausted = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(exhausted.status, 200);
        const exhaustedBody = (await exhausted.json()) as {
          data: { suggested: boolean; fallbackReason: string; remainingQuota: number };
        };
        assert.equal(exhaustedBody.data.suggested, false);
        assert.equal(exhaustedBody.data.fallbackReason, "quota_exceeded");
        assert.equal(exhaustedBody.data.remainingQuota, 0);
      }
    );

    // AI unavailable graceful fallback
    await withServer(
      (app) => {
        app.use(
          "/api/resources",
          createSmartUploadRouter({
            prisma: db.prisma,
            ai: createDisabledAiAdapter(),
            jwtSecret: TEST_SECRET,
          })
        );
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          data: { suggested: boolean; fallbackReason: string; tags: string[] };
        };
        assert.equal(body.data.suggested, false);
        assert.equal(body.data.fallbackReason, "ai_unavailable");
        assert.deepEqual(body.data.tags, []);
      }
    );

    // Hallucinated courseId is dropped, AI errors/empty fallbacks refund quota, and rate limit enforces 429.
    const db2 = createFakeDb();
    let callNum = 0;
    await withServer(
      (app) => {
        app.use(
          "/api/resources",
          createSmartUploadRouter({
            prisma: db2.prisma,
            ai: createFakeAi({
              suggest: async () => {
                callNum += 1;
                if (callNum === 2) {
                  throw new Error("Upstream AI timeout");
                }
                if (callNum === 3) {
                  return { tags: [] };
                }
                return {
                  title: "Mystery Exam",
                  courseId: "99999999-9999-4999-8999-999999999999",
                  tags: ["topic-a"],
                };
              },
            }),
            jwtSecret: TEST_SECRET,
            dailyLimit: 5,
            rateLimitMax: 3,
            rateLimitWindowMs: 60_000,
            pdfTextExtractor: async () => ["Sample text for suggest test."],
          })
        );
      },
      async (baseUrl) => {
        const first = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(first.status, 200);
        const firstBody = (await first.json()) as {
          data: {
            suggested: boolean;
            courseId: string | null;
            courseCode: string | null;
            remainingQuota: number;
          };
        };
        assert.equal(firstBody.data.suggested, true);
        assert.equal(firstBody.data.courseId, null);
        assert.equal(firstBody.data.courseCode, null);
        assert.equal(firstBody.data.remainingQuota, 4);

        const second = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(second.status, 200);
        const secondBody = (await second.json()) as {
          data: {
            suggested: boolean;
            fallbackReason: string;
            remainingQuota: number;
          };
        };
        assert.equal(secondBody.data.suggested, false);
        assert.equal(secondBody.data.fallbackReason, "ai_error");
        assert.equal(secondBody.data.remainingQuota, 4);

        const third = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(third.status, 200);
        const thirdBody = (await third.json()) as {
          data: {
            suggested: boolean;
            fallbackReason: string;
            remainingQuota: number;
          };
        };
        assert.equal(thirdBody.data.suggested, false);
        assert.equal(thirdBody.data.fallbackReason, "ai_error");
        assert.equal(thirdBody.data.remainingQuota, 4);

        // Verify daily aiUsage count reflects only the 1 successful call
        // while the durable burst bucket tracked all 3 requests.
        const usageRows = Array.from(db2.aiUsage.values());
        const dailyUsage = usageRows.find((row) => row.feature === "suggest");
        const burstUsage = usageRows.find(
          (row) => row.feature === "suggest_burst"
        );
        assert.equal(dailyUsage?.count, 1);
        assert.equal(burstUsage?.count, 3);

        const limited = await fetch(`${baseUrl}/api/resources/suggest`, {
          method: "POST",
          headers: { authorization: `Bearer ${makeToken(ID.userVerified)}` },
          body: buildPdfForm(),
        });
        assert.equal(limited.status, 429);
      }
    );
  });
});
