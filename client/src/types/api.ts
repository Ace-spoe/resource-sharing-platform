export type Role = "student" | "moderator" | "admin";

export type VerificationStatus = "unverified" | "verified" | "taken_down";

export type ResourceType = "past_exam" | "notes" | "slides" | "other";

export type Semester = "semester_1" | "semester_2" | "summer";

export type ExamType = "midterm" | "final" | "quiz" | "assignment" | "other";

export type AlumniRequestStatus = "pending" | "approved" | "rejected";

export type ReportStatus = "open" | "resolved" | "dismissed";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data: T;
  pagination?: PaginationMeta;
}

export interface Department {
  id: string;
  name: string;
  description?: string | null;
  courseCount?: number;
  _count?: {
    courses?: number;
  };
  createdAt?: string;
}

export interface CourseSummary {
  id: string;
  title: string;
  code: string;
}

export interface Course {
  id: string;
  title: string;
  code: string;
  description?: string | null;
  /** Legacy field fallback while transitioning from single department string */
  department?: string;
  departments?: Department[];
  resourceCount?: number;
  _count?: {
    resources?: number;
  };
  createdAt?: string;
}

export interface ModeratorScope {
  id: string;
  userId?: string;
  departmentId?: string | null;
  courseId?: string | null;
  department?: Pick<Department, "id" | "name"> | null;
  course?: CourseSummary | null;
  createdAt?: string;
}

export interface User {
  id: string;
  name: string | null;
  email: string;
  role: Role;
  emailVerifiedAt: string | null;
  backupEmail?: string | null;
  isAlumnus: boolean;
  hasPendingAlumniRequest?: boolean;
  graduationYear?: number | null;
  moderatorScopes?: ModeratorScope[];
  createdAt?: string | null;
}

export interface TagItem {
  id?: string;
  name: string;
  slug?: string;
}

export interface StudyResource {
  id: string;
  title: string;
  description?: string | null;
  resourceType: ResourceType;
  courseId: string;
  course?: CourseSummary & { departments?: Department[] };
  academicYear?: string | null;
  semester?: Semester | null;
  examType?: ExamType | null;
  teacherName?: string | null;
  fileUrl?: string | null;
  originalFilename?: string | null;
  /** Optional alias while migrating legacy fixtures */
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  contentHash?: string | null;
  verificationStatus: VerificationStatus;
  verifiedById?: string | null;
  verifiedAt?: string | null;
  takedownReason?: string | null;
  avgRating?: number | string | null;
  /** Optional alias while migrating legacy fixtures */
  averageRating?: number | string | null;
  ratingCount?: number;
  tags?: Array<TagItem | string>;
  uploader?: { id: string; name: string | null; isAlumnus?: boolean } | null;
  /** Optional alias while migrating legacy fixtures */
  uploadedBy?: { id: string; name: string | null; isAlumnus?: boolean } | null;
  createdAt: string;
  updatedAt?: string;
}

export interface MissingExamSlot {
  academicYear: string;
  semester: Semester;
  examType: ExamType;
}

export interface ArchiveExamGroup {
  examType: ExamType | "non_exam" | "unclassified";
  resources: StudyResource[];
}

export interface ArchiveSemesterGroup {
  semester: Semester | "unspecified" | "unclassified";
  examGroups: ArchiveExamGroup[];
}

export interface ArchiveYearGroup {
  academicYear: string;
  semesters: ArchiveSemesterGroup[];
}

export interface ArchiveResponse {
  course: Course;
  years: ArchiveYearGroup[];
  missingExams: MissingExamSlot[];
  totalResources: number;
  otherResources?: StudyResource[];
}

export interface ResourceRating {
  id: string;
  resourceId: string;
  userId?: string;
  score: number;
  review?: string | null;
  user?: { id?: string; name: string | null; isAlumnus?: boolean } | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AlumniRequest {
  id: string;
  userId: string;
  name: string;
  email: string;
  graduationYear: number;
  departmentId?: string | null;
  note?: string | null;
  status: AlumniRequestStatus;
  reviewNote?: string | null;
  reviewedById?: string | null;
  reviewedAt?: string | null;
  user?: Pick<User, "id" | "name" | "email" | "emailVerifiedAt"> | null;
  department?: Pick<Department, "id" | "name"> | null;
  createdAt: string;
}

export interface Report {
  id: string;
  resourceId: string;
  reporterId: string;
  reason: string;
  details?: string | null;
  status: ReportStatus;
  resolutionNote?: string | null;
  resolvedById?: string | null;
  resolvedAt?: string | null;
  resource?: Pick<
    StudyResource,
    "id" | "title" | "courseId" | "verificationStatus" | "course"
  > | null;
  reporter?: Pick<User, "id" | "name" | "email"> | null;
  createdAt: string;
}
