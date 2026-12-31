import { Router } from "express";
import { Prisma } from "../../generated/prisma/client.ts";
import type { PrismaClient } from "../db/prisma";
import {
  buildSafeHighlights,
  computeLexicalScore,
  type HighlightSegment,
} from "../services/retrievalScoring";
import {
  isValidUuid,
  type ExamType,
  type ResourceType,
  type Semester,
  type VerificationStatus,
} from "../utils/validation";

const MAX_QUERY_LENGTH = 200;
const MAX_FILTER_LENGTH = 100;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;

export interface PageSearchRow {
  resourceId: string;
  title: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  resourceType: ResourceType;
  academicYear: string | null;
  semester: Semester | null;
  examType: ExamType | null;
  verificationStatus: VerificationStatus;
  pageNo: number;
  ocrConfidence: number | null;
  needsReview: boolean;
  text: string;
  rank: number;
}

export interface PageSearchResultItem {
  resourceId: string;
  title: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  resourceType: ResourceType;
  academicYear: string | null;
  semester: Semester | null;
  examType: ExamType | null;
  verificationStatus: VerificationStatus;
  pageNo: number;
  ocrConfidence: number | null;
  needsReview: boolean;
  snippet: string;
  highlights: HighlightSegment[];
  score: number;
}

export interface SearchRouterDeps {
  prisma: PrismaClient;
  pageSearchFn?: (params: {
    query: string;
    course: string | null;
    department: string | null;
    limit: number;
  }) => Promise<PageSearchRow[]>;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function buildSqlFilters(course: string | null, department: string | null): Prisma.Sql {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`r.verification_status <> 'taken_down'`,
  ];

  if (course) {
    if (isValidUuid(course)) {
      conditions.push(Prisma.sql`c.id = ${course}::uuid`);
    } else {
      conditions.push(Prisma.sql`LOWER(c.code) = LOWER(${course})`);
    }
  }

  if (department) {
    if (isValidUuid(department)) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1
          FROM course_departments cd
          WHERE cd.course_id = r.course_id
            AND cd.department_id = ${department}::uuid
        )
      `);
    } else {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1
          FROM course_departments cd
          JOIN departments d ON d.id = cd.department_id
          WHERE cd.course_id = r.course_id
            AND LOWER(d.slug) = LOWER(${department})
        )
      `);
    }
  }

  return Prisma.join(conditions, " AND ");
}

async function runRawPostgresPageSearch(
  prisma: PrismaClient,
  params: {
    query: string;
    course: string | null;
    department: string | null;
    limit: number;
  }
): Promise<PageSearchRow[]> {
  const whereSql = buildSqlFilters(params.course, params.department);

  const ftsRows = await prisma.$queryRaw<PageSearchRow[]>`
    SELECT
      r.id AS "resourceId",
      r.title AS "title",
      c.id AS "courseId",
      c.code AS "courseCode",
      c.title AS "courseTitle",
      r.resource_type AS "resourceType",
      r.academic_year AS "academicYear",
      r.semester AS "semester",
      r.exam_type AS "examType",
      r.verification_status AS "verificationStatus",
      rp.page_no AS "pageNo",
      rp.ocr_confidence AS "ocrConfidence",
      rp.needs_review AS "needsReview",
      rp.text AS "text",
      ts_rank_cd(
        COALESCE(rp.search_vector, to_tsvector('english', rp.text)),
        websearch_to_tsquery('english', ${params.query})
      )::float8 AS "rank"
    FROM resource_pages rp
    JOIN resources r ON r.id = rp.resource_id
    JOIN courses c ON c.id = r.course_id
    WHERE ${whereSql}
      AND COALESCE(rp.search_vector, to_tsvector('english', rp.text)) @@ websearch_to_tsquery('english', ${params.query})
    ORDER BY "rank" DESC, r.verification_status = 'verified' DESC, rp.page_no ASC
    LIMIT ${params.limit}
  `;

  if (ftsRows.length > 0) {
    return ftsRows;
  }

  const likePattern = `%${escapeLikePattern(params.query)}%`;
  return await prisma.$queryRaw<PageSearchRow[]>`
    SELECT
      r.id AS "resourceId",
      r.title AS "title",
      c.id AS "courseId",
      c.code AS "courseCode",
      c.title AS "courseTitle",
      r.resource_type AS "resourceType",
      r.academic_year AS "academicYear",
      r.semester AS "semester",
      r.exam_type AS "examType",
      r.verification_status AS "verificationStatus",
      rp.page_no AS "pageNo",
      rp.ocr_confidence AS "ocrConfidence",
      rp.needs_review AS "needsReview",
      rp.text AS "text",
      0.0::float8 AS "rank"
    FROM resource_pages rp
    JOIN resources r ON r.id = rp.resource_id
    JOIN courses c ON c.id = r.course_id
    WHERE ${whereSql}
      AND rp.text ILIKE ${likePattern} ESCAPE '\\'
    ORDER BY r.verification_status = 'verified' DESC, rp.page_no ASC
    LIMIT ${params.limit}
  `;
}

async function runPrismaFallbackPageSearch(
  prisma: PrismaClient,
  params: {
    query: string;
    course: string | null;
    department: string | null;
    limit: number;
  }
): Promise<PageSearchRow[]> {
  const courseFilter: Prisma.CourseWhereInput = {};
  if (params.course) {
    if (isValidUuid(params.course)) {
      courseFilter.id = params.course;
    } else {
      courseFilter.code = { equals: params.course, mode: "insensitive" };
    }
  }
  if (params.department) {
    if (isValidUuid(params.department)) {
      courseFilter.departments = {
        some: { departmentId: params.department },
      };
    } else {
      courseFilter.departments = {
        some: {
          department: {
            slug: { equals: params.department, mode: "insensitive" },
          },
        },
      };
    }
  }

  const pages = await prisma.resourcePage.findMany({
    where: {
      resource: {
        verificationStatus: { not: "taken_down" },
        ...(Object.keys(courseFilter).length > 0 ? { course: courseFilter } : {}),
      },
    },
    include: {
      resource: {
        select: {
          id: true,
          title: true,
          courseId: true,
          resourceType: true,
          academicYear: true,
          semester: true,
          examType: true,
          verificationStatus: true,
          course: { select: { id: true, code: true, title: true } },
        },
      },
    },
  });

  const lowerQuery = params.query.toLowerCase();
  const rows: PageSearchRow[] = [];

  for (const page of pages) {
    const resource = page.resource;
    if (resource.verificationStatus === "taken_down") continue;
    const lex = computeLexicalScore(params.query, page.text, resource.title);
    const hasSubstring = page.text.toLowerCase().includes(lowerQuery);
    if (lex <= 0 && !hasSubstring) continue;

    rows.push({
      resourceId: resource.id,
      title: resource.title,
      courseId: resource.course.id,
      courseCode: resource.course.code,
      courseTitle: resource.course.title,
      resourceType: resource.resourceType,
      academicYear: resource.academicYear,
      semester: resource.semester,
      examType: resource.examType,
      verificationStatus: resource.verificationStatus,
      pageNo: page.pageNo,
      ocrConfidence: page.ocrConfidence,
      needsReview: page.needsReview,
      text: page.text,
      rank: lex,
    });
  }

  return rows
    .sort((a, b) => {
      if (b.rank !== a.rank) return b.rank - a.rank;
      return a.pageNo - b.pageNo;
    })
    .slice(0, params.limit);
}

function parseLimit(raw: unknown): number | null {
  if (raw === undefined || raw === "") return DEFAULT_SEARCH_LIMIT;
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    return null;
  }
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 1) return null;
  return Math.min(parsed, MAX_SEARCH_LIMIT);
}

export function createSearchRouter(deps: SearchRouterDeps): Router {
  const { prisma, pageSearchFn } = deps;
  const router = Router();

  router.get("/", async (req, res, next) => {
    try {
      const rawQuery = req.query.q;
      if (typeof rawQuery !== "string") {
        res.status(400).json({
          success: false,
          message: "Query parameter q is required.",
        });
        return;
      }

      const query = rawQuery.trim();
      if (query.length < 1) {
        res.status(400).json({
          success: false,
          message: "Query parameter q must not be empty.",
        });
        return;
      }
      if (query.length > MAX_QUERY_LENGTH) {
        res.status(400).json({
          success: false,
          message: `Query parameter q must be at most ${MAX_QUERY_LENGTH} characters.`,
        });
        return;
      }

      const limit = parseLimit(req.query.limit);
      if (limit === null) {
        res.status(400).json({
          success: false,
          message: "Query parameter limit must be a positive integer.",
        });
        return;
      }

      const course =
        typeof req.query.course === "string" && req.query.course.trim()
          ? req.query.course.trim()
          : null;
      if (course && course.length > MAX_FILTER_LENGTH) {
        res.status(400).json({
          success: false,
          message: `Query parameter course must be at most ${MAX_FILTER_LENGTH} characters.`,
        });
        return;
      }

      const department =
        typeof req.query.department === "string" && req.query.department.trim()
          ? req.query.department.trim()
          : null;
      if (department && department.length > MAX_FILTER_LENGTH) {
        res.status(400).json({
          success: false,
          message: `Query parameter department must be at most ${MAX_FILTER_LENGTH} characters.`,
        });
        return;
      }

      const params = { query, course, department, limit };
      const rows = pageSearchFn
        ? await pageSearchFn(params)
        : typeof prisma.$queryRaw === "function"
          ? await runRawPostgresPageSearch(prisma, params)
          : await runPrismaFallbackPageSearch(prisma, params);

      const items: PageSearchResultItem[] = [];
      for (const row of rows) {
        // Defense-in-depth: never expose taken_down resources.
        if (row.verificationStatus === "taken_down") continue;

        const { snippet, highlights } = buildSafeHighlights(row.text, query);
        const numericRank = Number.isFinite(row.rank) ? row.rank : 0;
        const score =
          numericRank > 0
            ? Number(numericRank.toFixed(6))
            : computeLexicalScore(query, row.text, row.title);

        items.push({
          resourceId: row.resourceId,
          title: row.title,
          courseId: row.courseId,
          courseCode: row.courseCode,
          courseTitle: row.courseTitle,
          resourceType: row.resourceType,
          academicYear: row.academicYear,
          semester: row.semester,
          examType: row.examType,
          verificationStatus: row.verificationStatus,
          pageNo: row.pageNo,
          ocrConfidence: row.ocrConfidence,
          needsReview: row.needsReview,
          snippet,
          highlights,
          score,
        });
      }

      const limited = items.slice(0, limit);
      res.status(200).json({
        success: true,
        message:
          limited.length > 0
            ? "Search results retrieved successfully."
            : "No matching pages found.",
        data: {
          query,
          items: limited,
          total: limited.length,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
