import type { ExamType, Semester } from "./validation";

const SEMESTER_ORDER: ReadonlyArray<Semester | "unspecified"> = [
  "semester_1",
  "semester_2",
  "summer",
  "unspecified",
];

const EXAM_TYPE_ORDER: ReadonlyArray<ExamType | "non_exam"> = [
  "midterm",
  "final",
  "quiz",
  "assignment",
  "other",
  "non_exam",
];

const SEMESTER_RANK = new Map<string, number>(
  SEMESTER_ORDER.map((value, index) => [value, index])
);

const EXAM_TYPE_RANK = new Map<string, number>(
  EXAM_TYPE_ORDER.map((value, index) => [value, index])
);

export const UNSPECIFIED_YEAR = "Unspecified";
export const UNSPECIFIED_SEMESTER = "unspecified";
export const NON_EXAM_TYPE = "non_exam";

export interface ArchiveResourceLike {
  resourceType?: string | null;
  academicYear?: string | null;
  semester?: Semester | null;
  examType?: ExamType | null;
}

export interface ArchiveExamGroup<T> {
  examType: ExamType | typeof NON_EXAM_TYPE;
  resources: T[];
}

export interface ArchiveSemesterGroup<T> {
  semester: Semester | typeof UNSPECIFIED_SEMESTER;
  examGroups: ArchiveExamGroup<T>[];
  resources: T[];
}

export interface ArchiveYearGroup<T> {
  academicYear: string;
  semesters: ArchiveSemesterGroup<T>[];
  totalResources: number;
}

export interface MissingExamEntry {
  academicYear: string;
  semester: Semester;
  examType: "midterm" | "final";
}

export interface GroupedArchive<T> {
  years: ArchiveYearGroup<T>[];
  missingExams: MissingExamEntry[];
  totalResources: number;
}

function extractLeadingYear(year: string): number {
  const match = /^(\d{4})/.exec(year);
  return match ? Number(match[1]) : -1;
}

function compareYearsDesc(a: string, b: string): number {
  if (a === b) return 0;
  if (a === UNSPECIFIED_YEAR) return 1;
  if (b === UNSPECIFIED_YEAR) return -1;

  const yearDiff = extractLeadingYear(b) - extractLeadingYear(a);
  if (yearDiff !== 0) return yearDiff;

  return b.localeCompare(a);
}

function compareSemesters(
  a: Semester | typeof UNSPECIFIED_SEMESTER,
  b: Semester | typeof UNSPECIFIED_SEMESTER
): number {
  return (SEMESTER_RANK.get(a) ?? 99) - (SEMESTER_RANK.get(b) ?? 99);
}

function compareExamTypes(
  a: ExamType | typeof NON_EXAM_TYPE,
  b: ExamType | typeof NON_EXAM_TYPE
): number {
  return (EXAM_TYPE_RANK.get(a) ?? 99) - (EXAM_TYPE_RANK.get(b) ?? 99);
}

export function groupResourcesForArchive<T extends ArchiveResourceLike>(
  resources: T[]
): GroupedArchive<T> {
  const yearMap = new Map<
    string,
    Map<
      Semester | typeof UNSPECIFIED_SEMESTER,
      Map<ExamType | typeof NON_EXAM_TYPE, T[]>
    >
  >();

  // Track exam types seen per concrete (academicYear, semester) for past_exam entries
  const pastExamCoverage = new Map<
    string,
    { academicYear: string; semester: Semester; examTypes: Set<string> }
  >();

  for (const resource of resources) {
    const yearKey =
      typeof resource.academicYear === "string" && resource.academicYear.trim()
        ? resource.academicYear.trim()
        : UNSPECIFIED_YEAR;
    const semesterKey: Semester | typeof UNSPECIFIED_SEMESTER =
      resource.semester ?? UNSPECIFIED_SEMESTER;
    const examTypeKey: ExamType | typeof NON_EXAM_TYPE =
      resource.examType ?? NON_EXAM_TYPE;

    let semesterMap = yearMap.get(yearKey);
    if (!semesterMap) {
      semesterMap = new Map();
      yearMap.set(yearKey, semesterMap);
    }

    let examMap = semesterMap.get(semesterKey);
    if (!examMap) {
      examMap = new Map();
      semesterMap.set(semesterKey, examMap);
    }

    let bucket = examMap.get(examTypeKey);
    if (!bucket) {
      bucket = [];
      examMap.set(examTypeKey, bucket);
    }
    bucket.push(resource);

    if (
      resource.resourceType === "past_exam" &&
      yearKey !== UNSPECIFIED_YEAR &&
      semesterKey !== UNSPECIFIED_SEMESTER
    ) {
      const coverageKey = `${yearKey}::${semesterKey}`;
      let entry = pastExamCoverage.get(coverageKey);
      if (!entry) {
        entry = {
          academicYear: yearKey,
          semester: semesterKey,
          examTypes: new Set<string>(),
        };
        pastExamCoverage.set(coverageKey, entry);
      }
      if (resource.examType) {
        entry.examTypes.add(resource.examType);
      }
    }
  }

  const years: ArchiveYearGroup<T>[] = [...yearMap.entries()]
    .sort(([a], [b]) => compareYearsDesc(a, b))
    .map(([academicYear, semesterMap]) => {
      let totalResources = 0;
      const semesters: ArchiveSemesterGroup<T>[] = [...semesterMap.entries()]
        .sort(([a], [b]) => compareSemesters(a, b))
        .map(([semester, examMap]) => {
          const examGroups: ArchiveExamGroup<T>[] = [...examMap.entries()]
            .sort(([a], [b]) => compareExamTypes(a, b))
            .map(([examType, items]) => ({
              examType,
              resources: items,
            }));

          const flatResources = examGroups.flatMap((group) => group.resources);
          totalResources += flatResources.length;

          return {
            semester,
            examGroups,
            resources: flatResources,
          };
        });

      return {
        academicYear,
        semesters,
        totalResources,
      };
    });

  const missingExams: MissingExamEntry[] = [];
  const sortedCoverage = [...pastExamCoverage.values()].sort((a, b) => {
    const yearCmp = compareYearsDesc(a.academicYear, b.academicYear);
    if (yearCmp !== 0) return yearCmp;
    return compareSemesters(a.semester, b.semester);
  });

  for (const entry of sortedCoverage) {
    if (!entry.examTypes.has("midterm")) {
      missingExams.push({
        academicYear: entry.academicYear,
        semester: entry.semester,
        examType: "midterm",
      });
    }
    if (!entry.examTypes.has("final")) {
      missingExams.push({
        academicYear: entry.academicYear,
        semester: entry.semester,
        examType: "final",
      });
    }
  }

  return {
    years,
    missingExams,
    totalResources: resources.length,
  };
}

export interface DepartmentRef {
  id: string;
  name: string;
  slug: string;
}

export interface CourseDepartmentJoin {
  department: DepartmentRef;
}

export interface CourseInput {
  id: string;
  title: string;
  code: string;
  department: string | null;
  departments?: CourseDepartmentJoin[];
  _count?: { resources?: number };
  resourceCount?: number;
  createdAt: Date | null;
}

export interface FormattedCourse {
  id: string;
  title: string;
  code: string;
  department: string | null;
  departments: DepartmentRef[];
  resourceCount: number;
  createdAt: Date | null;
}

export function formatCourse(course: CourseInput): FormattedCourse {
  const departments = (course.departments ?? []).map((link) => ({
    id: link.department.id,
    name: link.department.name,
    slug: link.department.slug,
  }));

  return {
    id: course.id,
    title: course.title,
    code: course.code,
    department: course.department,
    departments,
    resourceCount: course.resourceCount ?? course._count?.resources ?? 0,
    createdAt: course.createdAt,
  };
}

export interface ResourceCourseRef {
  id: string;
  title: string;
  code: string;
  departments?: CourseDepartmentJoin[];
}

export interface ResourceUserRef {
  id: string;
  name: string;
  isAlumnus?: boolean;
  avatarConfig?: unknown;
}

export interface ResourceInput {
  tags: Array<{ tag: { name: string } }>;
  course: ResourceCourseRef;
  uploader: ResourceUserRef | null;
  verifiedBy?: ResourceUserRef | null;
  publicId?: string | null;
  avgRating?: number | string | { toString(): string } | null;
  _count?: { comments?: number };
  [key: string]: unknown;
}

export function formatResource<T extends ResourceInput>(resource: T) {
  const {
    publicId: _hiddenPublicId,
    avgRating,
    tags,
    course,
    uploader,
    verifiedBy,
    _count,
    ...rest
  } = resource;

  const formattedCourse: {
    id: string;
    title: string;
    code: string;
    departments?: DepartmentRef[];
  } = {
    id: course.id,
    title: course.title,
    code: course.code,
  };

  if (course.departments) {
    formattedCourse.departments = course.departments.map((link) => ({
      id: link.department.id,
      name: link.department.name,
      slug: link.department.slug,
    }));
  }

  return {
    ...rest,
    avgRating: Number(avgRating ?? 0),
    ...(_count?.comments !== undefined ? { commentCount: _count.comments } : {}),
    tags: tags.map((rt) => rt.tag.name),
    course: formattedCourse,
    uploader: uploader
      ? {
          id: uploader.id,
          name: uploader.name,
          ...(uploader.isAlumnus !== undefined
            ? { isAlumnus: uploader.isAlumnus }
            : {}),
          ...(uploader.avatarConfig !== undefined
            ? { avatarConfig: uploader.avatarConfig }
            : {}),
        }
      : null,
    ...(verifiedBy !== undefined
      ? {
          verifiedBy: verifiedBy
            ? { id: verifiedBy.id, name: verifiedBy.name }
            : null,
        }
      : {}),
  };
}
