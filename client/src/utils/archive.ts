export interface OptionItem {
  value: string;
  label: string;
}

export const RESOURCE_TYPE_OPTIONS: ReadonlyArray<OptionItem> = [
  { value: "past_exam", label: "Past exam" },
  { value: "notes", label: "Notes" },
  { value: "slides", label: "Slides" },
  { value: "other", label: "Other" },
];

export const SEMESTER_OPTIONS: ReadonlyArray<OptionItem> = [
  { value: "semester_1", label: "Semester 1" },
  { value: "semester_2", label: "Semester 2" },
  { value: "summer", label: "Summer" },
];

export const EXAM_TYPE_OPTIONS: ReadonlyArray<OptionItem> = [
  { value: "midterm", label: "Midterm" },
  { value: "final", label: "Final" },
  { value: "quiz", label: "Quiz" },
  { value: "assignment", label: "Assignment" },
  { value: "other", label: "Other" },
];

export const VERIFICATION_FILTER_OPTIONS: ReadonlyArray<OptionItem> = [
  { value: "verified", label: "Verified" },
  { value: "unverified", label: "Unverified" },
];

export const SORT_OPTIONS: ReadonlyArray<OptionItem> = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "top_rated", label: "Top rated" },
  { value: "popular", label: "Most rated" },
];

export const ARCHIVE_EXAM_TYPE_ORDER: ReadonlyArray<string> = [
  "midterm",
  "final",
  "quiz",
  "assignment",
  "other",
  "non_exam",
  "unclassified",
];

function sentenceCaseFallback(value: string): string {
  const spaced = value.trim().replaceAll("_", " ");
  if (!spaced) return "";
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatSemester(semester?: string | null): string {
  if (!semester) return "Unspecified";
  switch (semester.trim().toLowerCase()) {
    case "semester_1":
      return "Semester 1";
    case "semester_2":
      return "Semester 2";
    case "summer":
      return "Summer";
    case "unspecified":
    case "unclassified":
      return "Unspecified";
    default:
      return sentenceCaseFallback(semester);
  }
}

export function formatExamType(examType?: string | null): string {
  if (!examType) return "Unspecified";
  switch (examType.trim().toLowerCase()) {
    case "midterm":
      return "Midterm";
    case "final":
      return "Final";
    case "quiz":
      return "Quiz";
    case "assignment":
      return "Assignment";
    case "other":
      return "Other";
    case "non_exam":
    case "unclassified":
      return "Non-exam resources";
    default:
      return sentenceCaseFallback(examType);
  }
}

export function formatResourceType(type?: string | null): string {
  if (!type) return "Study resource";
  switch (type.trim().toLowerCase()) {
    case "past_exam":
      return "Past exam";
    case "notes":
      return "Notes";
    case "slides":
      return "Slides";
    case "other":
      return "Other";
    default:
      return sentenceCaseFallback(type);
  }
}

export function formatAcademicYear(year?: string | null): string {
  if (!year || !year.trim()) return "Unspecified";
  return year.trim();
}

export function formatFileSize(bytes?: number | null): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 10 ? Math.round(kb) : kb.toFixed(1).replace(/\.0$/, "")} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace(/\.0$/, "")} MB`;
}

export interface ResourceSearchFilters {
  search?: string | null;
  department?: string | null;
  course?: string | null;
  type?: string | null;
  academicYear?: string | null;
  semester?: string | null;
  examType?: string | null;
  teacherName?: string | null;
  tag?: string | null;
  verificationStatus?: string | null;
  sort?: string | null;
  page?: number | string | null;
  limit?: number | string | null;
}

export function sanitizePublicVerificationStatus(
  status?: string | null
): "unverified" | "verified" | "" {
  if (!status) return "";
  const normalized = status.trim().toLowerCase();
  if (normalized === "verified" || normalized === "unverified") {
    return normalized;
  }
  return "";
}

export function buildResourceSearchParams(
  filters: ResourceSearchFilters
): URLSearchParams {
  const params = new URLSearchParams();

  const addIfPresent = (key: string, value?: string | null) => {
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    if (trimmed) {
      params.set(key, trimmed);
    }
  };

  addIfPresent("search", filters.search);
  addIfPresent("department", filters.department);
  addIfPresent("course", filters.course);
  addIfPresent("type", filters.type);
  addIfPresent("academicYear", filters.academicYear);
  addIfPresent("semester", filters.semester);
  addIfPresent("examType", filters.examType);
  addIfPresent("teacherName", filters.teacherName);
  addIfPresent("tag", filters.tag);

  const publicStatus = sanitizePublicVerificationStatus(
    filters.verificationStatus
  );
  if (publicStatus) {
    params.set("verificationStatus", publicStatus);
  }

  addIfPresent("sort", filters.sort);

  if (filters.page !== undefined && filters.page !== null && filters.page !== "") {
    const parsedPage = Number(filters.page);
    if (Number.isInteger(parsedPage) && parsedPage >= 1) {
      params.set("page", String(parsedPage));
    }
  }

  if (
    filters.limit !== undefined &&
    filters.limit !== null &&
    filters.limit !== ""
  ) {
    const parsedLimit = Number(filters.limit);
    if (Number.isInteger(parsedLimit) && parsedLimit >= 1) {
      params.set("limit", String(parsedLimit));
    }
  }

  return params;
}

export interface UploadLinkParams {
  courseId?: string | null;
  academicYear?: string | null;
  semester?: string | null;
  examType?: string | null;
  resourceType?: string | null;
}

export function buildUploadLink(values: UploadLinkParams): string {
  const params = new URLSearchParams();
  if (values.courseId?.trim()) {
    params.set("courseId", values.courseId.trim());
  }
  if (values.academicYear?.trim() && values.academicYear !== "Unspecified") {
    params.set("academicYear", values.academicYear.trim());
  }
  if (
    values.semester?.trim() &&
    values.semester !== "unspecified" &&
    values.semester !== "unclassified"
  ) {
    params.set("semester", values.semester.trim());
  }
  if (
    values.examType?.trim() &&
    values.examType !== "non_exam" &&
    values.examType !== "unclassified"
  ) {
    params.set("examType", values.examType.trim());
  }
  if (values.resourceType?.trim()) {
    params.set("resourceType", values.resourceType.trim());
  }
  const query = params.toString();
  return query ? `/upload?${query}` : "/upload";
}
