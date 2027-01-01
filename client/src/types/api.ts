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
  bio?: string | null;
  displayTag?: string | null;
  avatarConfig?: AvatarConfig | null;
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
  pageCount?: number | null;
  ingestionStatus?: IngestionStatus | string;
  ingestionError?: string | null;
  indexedAt?: string | null;
  needsOcrReview?: boolean;
  lowConfidencePages?: number[];
  avgRating?: number | string | null;
  /** Optional alias while migrating legacy fixtures */
  averageRating?: number | string | null;
  ratingCount?: number;
  commentCount?: number;
  tags?: Array<TagItem | string>;
  uploader?: {
    id: string;
    name: string | null;
    isAlumnus?: boolean;
    avatarConfig?: AvatarConfig | null;
  } | null;
  /** Optional alias while migrating legacy fixtures */
  uploadedBy?: {
    id: string;
    name: string | null;
    isAlumnus?: boolean;
    avatarConfig?: AvatarConfig | null;
  } | null;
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
  targetType?: ReportTargetType;
  resourceId: string | null;
  resourceCommentId?: string | null;
  coursePostId?: string | null;
  coursePostCommentId?: string | null;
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
  resourceComment?: {
    id: string;
    body: string;
    isRemoved: boolean;
    resourceId: string;
    resource?: {
      id: string;
      title: string;
      courseId: string;
      course?: CourseSummary;
    } | null;
    author?: { id: string; name: string } | null;
  } | null;
  coursePost?: {
    id: string;
    title: string;
    body: string;
    type: CoursePostType;
    status: CoursePostStatus;
    courseId: string;
    course?: CourseSummary;
    author?: { id: string; name: string } | null;
  } | null;
  coursePostComment?: {
    id: string;
    body: string;
    isRemoved: boolean;
    postId: string;
    post?: {
      id: string;
      title: string;
      courseId: string;
      course?: CourseSummary;
    } | null;
    author?: { id: string; name: string } | null;
  } | null;
  reporter?: Pick<User, "id" | "name" | "email"> | null;
  createdAt: string;
}

/* ---------- CampArc v2 (R2: Intelligence) ---------- */

export type IngestionStatus = "pending" | "processing" | "completed" | "failed";

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface PageSearchResultItem {
  resourceId: string;
  title: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  resourceType: ResourceType;
  academicYear?: string | null;
  semester?: Semester | null;
  examType?: ExamType | null;
  verificationStatus: VerificationStatus;
  pageNo: number;
  ocrConfidence?: number | null;
  needsReview: boolean;
  snippet: string;
  highlights: HighlightSegment[];
  score: number;
}

export interface PageSearchResponse {
  query: string;
  items: PageSearchResultItem[];
  total: number;
}

export interface ResourceSuggestData {
  suggested: boolean;
  fallbackReason?: string;
  title?: string;
  courseId?: string | null;
  courseCode?: string | null;
  academicYear?: string | null;
  semester?: Semester | null;
  resourceType?: ResourceType | null;
  examType?: ExamType | null;
  tags: string[];
  remainingQuota?: number;
}

export interface InsightSourceRef {
  questionId: string;
  resourceId: string;
  title: string;
  pageNo: number;
  academicYear?: string | null;
  questionNumber?: string | null;
  excerpt: string;
  approved: boolean;
  verificationStatus?: VerificationStatus;
}

export interface CourseTopicInsight {
  topicId: string;
  name: string;
  slug: string;
  approved: boolean;
  questionCount: number;
  byYear: Record<string, number>;
  sources: InsightSourceRef[];
}

export interface CourseInsightsData {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  years: string[];
  totalQuestions: number;
  topics: CourseTopicInsight[];
  cached?: boolean;
}

export interface AskCitation {
  index: number;
  resourceId: string;
  title: string;
  pageNo: number;
  excerpt: string;
  verificationStatus?: VerificationStatus;
}

export interface AskCourseResponse {
  answer: string;
  refused: boolean;
  citations: AskCitation[];
  cached: boolean;
  aiAvailable: boolean;
  retrievalMode: "hybrid_pgvector" | "hybrid_floats" | "tsvector_keyword";
  remainingQuota?: number;
}

export interface ModerationOcrPage {
  id: string;
  resourceId: string;
  pageNo: number;
  text: string;
  extractionMethod: string;
  ocrConfidence?: number | null;
  needsReview: boolean;
  reviewNote?: string | null;
  resource: {
    id: string;
    title: string;
    courseId: string;
    verificationStatus: VerificationStatus;
    course: CourseSummary;
  };
  updatedAt: string;
}

export interface ModerationTopic {
  id: string;
  courseId: string;
  name: string;
  slug: string;
  approved: boolean;
  course: CourseSummary;
  questionCount: number;
  questions: Array<{
    id: string;
    resourceId: string;
    pageNo: number;
    questionNumber?: string | null;
    text: string;
    academicYear?: string | null;
    approved: boolean;
    resource?: { id: string; title: string };
  }>;
}

/* ---------- CampArc v3 (R3: Community & Identity) ---------- */

export type CommentTag = "general" | "clarification" | "errata" | "solution";

export type CoursePostType =
  | "clarification"
  | "errata"
  | "solution"
  | "resource_request";

export type CoursePostStatus = "open" | "answered" | "fulfilled" | "removed";

export type ReportTargetType =
  | "resource"
  | "resource_comment"
  | "course_post"
  | "course_post_comment";

export type BadgeId =
  | "first_archive"
  | "verified_contributor"
  | "archive_pillar"
  | "errata_spotter"
  | "solution_sharer"
  | "request_fulfiller"
  | "trusted_helper"
  | "course_steward";

export type AvatarBackdrop =
  | "paper"
  | "stone"
  | "teal_wash"
  | "ochre_wash"
  | "sage_grid"
  | "ink_slate";

export type AvatarCloakColor =
  | "teal"
  | "slate"
  | "ochre"
  | "forest"
  | "burgundy"
  | "midnight";

export type AvatarEyes = "calm" | "dots" | "arch" | "glasses" | "focused";

export type AvatarHeadwear =
  | "none"
  | "cap"
  | "bookmark_band"
  | "mortarboard"
  | "quill_beret"
  | "laurel_clip";

export type AvatarProp =
  | "none"
  | "sheet"
  | "pencil"
  | "open_book"
  | "lantern"
  | "stamp"
  | "key";

export interface AvatarConfig {
  backdrop: AvatarBackdrop;
  cloakColor: AvatarCloakColor;
  eyes: AvatarEyes;
  headwear: AvatarHeadwear;
  prop: AvatarProp;
  pin: "none" | BadgeId;
}

export interface PublicAuthor {
  id: string;
  name: string;
  role: Role;
  isAlumnus: boolean;
  graduationYear?: number | null;
  displayTag?: string | null;
  avatarConfig: AvatarConfig;
}

export interface ResourceComment {
  id: string;
  resourceId: string;
  parentId: string | null;
  pageNo: number | null;
  body: string;
  tag: CommentTag;
  upvotesCount: number;
  isAcceptedSolution: boolean;
  isRemoved: boolean;
  viewerHasVoted: boolean;
  author: PublicAuthor | null;
  createdAt: string;
  updatedAt: string;
  replies: ResourceComment[];
}

export interface ResourceCommentsResponse {
  resourceId: string;
  sort: "top" | "new";
  totalCount: number;
  comments: ResourceComment[];
}

export interface CoursePostResourceRef {
  id: string;
  title: string;
  resourceType: ResourceType;
  academicYear?: string | null;
  semester?: Semester | null;
  examType?: ExamType | null;
  verificationStatus: VerificationStatus;
}

export interface CoursePost {
  id: string;
  courseId: string;
  course?: CourseSummary;
  type: CoursePostType;
  title: string;
  body: string;
  linkedResourceId?: string | null;
  linkedResource?: CoursePostResourceRef | null;
  linkedPageNo?: number | null;
  requestedAcademicYear?: string | null;
  requestedSemester?: Semester | null;
  requestedExamType?: ExamType | null;
  fulfilledByResourceId?: string | null;
  fulfilledByResource?: CoursePostResourceRef | null;
  status: CoursePostStatus;
  upvotesCount: number;
  commentsCount: number;
  viewerHasVoted: boolean;
  author: PublicAuthor;
  createdAt: string;
  updatedAt: string;
}

export interface CoursePostComment {
  id: string;
  postId: string;
  parentId: string | null;
  body: string;
  upvotesCount: number;
  isRemoved: boolean;
  viewerHasVoted: boolean;
  author: PublicAuthor | null;
  createdAt: string;
  updatedAt: string;
  replies: CoursePostComment[];
}

export interface CoursePostDetail extends CoursePost {
  comments: CoursePostComment[];
}

export interface CourseContributor {
  user: PublicAuthor;
  verifiedUploads: number;
  totalUploads: number;
}

export interface BadgeInfo {
  id: BadgeId;
  name: string;
  description: string;
  criteria: string;
  icon: string;
  sortOrder: number;
  earned: boolean;
  awardedAt: string | null;
}

export interface ContributorProfileResponse {
  user: PublicAuthor & {
    bio?: string | null;
    createdAt?: string | null;
  };
  stats: {
    verifiedUploads: number;
    totalUploads: number;
    helpfulSolutions: number;
    requestsFulfilled: number;
    totalUpvotes: number;
  };
  badges: BadgeInfo[];
  resources: Array<{
    id: string;
    title: string;
    resourceType: ResourceType;
    academicYear?: string | null;
    semester?: Semester | null;
    examType?: ExamType | null;
    verificationStatus: VerificationStatus;
    avgRating: number;
    ratingCount: number;
    commentCount: number;
    course: CourseSummary;
    createdAt: string;
  }>;
  posts: Array<{
    id: string;
    courseId: string;
    type: CoursePostType;
    title: string;
    status: CoursePostStatus;
    upvotesCount: number;
    commentsCount: number;
    createdAt: string;
    course: CourseSummary;
  }>;
  comments: Array<{
    id: string;
    resourceId: string;
    pageNo: number | null;
    body: string;
    tag: CommentTag;
    upvotesCount: number;
    isAcceptedSolution: boolean;
    createdAt: string;
    resource: {
      id: string;
      title: string;
      course: CourseSummary;
    };
  }>;
}
