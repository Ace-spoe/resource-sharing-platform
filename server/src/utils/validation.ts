import { createHash } from "node:crypto";

export const ROLES = ["student", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const RESOURCE_TYPES = ["past_exam", "notes", "slides", "other"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const VERIFICATION_STATUSES = [
  "unverified",
  "verified",
  "taken_down",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const SEMESTERS = ["semester_1", "semester_2", "summer"] as const;
export type Semester = (typeof SEMESTERS)[number];

export const EXAM_TYPES = [
  "midterm",
  "final",
  "quiz",
  "assignment",
  "other",
] as const;
export type ExamType = (typeof EXAM_TYPES)[number];

export const ALUMNI_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
] as const;
export type AlumniRequestStatus = (typeof ALUMNI_REQUEST_STATUSES)[number];

export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const JOB_TYPES = [
  "ingest_resource",
  "extract_topics",
  "embed_resource",
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = [
  "pending",
  "running",
  "completed",
  "failed",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const INGESTION_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
] as const;
export type IngestionStatus = (typeof INGESTION_STATUSES)[number];

export function slugifyTopic(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function normalizeQuestionKey(question: string): string {
  return question
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?.!,;:]+$/g, "");
}

export function parsePositivePage(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isInteger(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMAIL_LOCAL_REGEX = /^[^\s@]+$/;
const EMAIL_DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function slugifyDepartment(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeAcademicYear(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const singleMatch = /^(\d{4})$/.exec(trimmed);
  if (singleMatch) {
    const year = Number(singleMatch[1]);
    if (year < 1900 || year > 2100) return null;
    return singleMatch[1];
  }

  const rangeMatch = /^(\d{4})\s*[/\-]\s*(\d{2}|\d{4})$/.exec(trimmed);
  if (!rangeMatch) return null;

  const startYear = Number(rangeMatch[1]);
  if (startYear < 1900 || startYear > 2100) return null;

  const endPart = rangeMatch[2];
  const expectedNextYear = startYear + 1;

  if (endPart.length === 4) {
    if (Number(endPart) !== expectedNextYear) return null;
  } else {
    const expectedTwoDigit = expectedNextYear % 100;
    if (Number(endPart) !== expectedTwoDigit) return null;
  }

  const shortEnd = String(expectedNextYear % 100).padStart(2, "0");
  return `${startYear}/${shortEnd}`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;

  const parts = trimmed.split("@");
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (!local || local.length > 64 || !EMAIL_LOCAL_REGEX.test(local)) {
    return false;
  }
  if (!domain || domain.length > 253 || !domain.includes(".")) {
    return false;
  }

  const labels = domain.split(".");
  return labels.every((label) => EMAIL_DOMAIN_LABEL_REGEX.test(label));
}

export function isAllowedStudentEmail(
  email: string,
  allowedDomains: string[]
): boolean {
  if (!isValidEmail(email)) return false;

  const domain = email.trim().toLowerCase().split("@")[1];
  const normalizedAllowed = allowedDomains
    .map((entry) => entry.trim().toLowerCase().replace(/^[@.]+/, ""))
    .filter((entry) => entry.length > 0);

  if (normalizedAllowed.length === 0) return false;

  return normalizedAllowed.some(
    (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
  );
}

export function computeContentHash(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id.trim());
}
