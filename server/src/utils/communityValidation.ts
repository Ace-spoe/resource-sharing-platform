import { z } from "zod";
import { EXAM_TYPES, SEMESTERS, normalizeAcademicYear } from "./validation";

export const COMMENT_TAGS = [
  "general",
  "clarification",
  "errata",
  "solution",
] as const;
export type CommentTag = (typeof COMMENT_TAGS)[number];

export const COURSE_POST_TYPES = [
  "clarification",
  "errata",
  "solution",
  "resource_request",
] as const;
export type CoursePostType = (typeof COURSE_POST_TYPES)[number];

export const COURSE_POST_STATUSES = [
  "open",
  "answered",
  "fulfilled",
  "removed",
] as const;
export type CoursePostStatus = (typeof COURSE_POST_STATUSES)[number];

export const REPORT_TARGET_TYPES = [
  "resource",
  "resource_comment",
  "course_post",
  "course_post_comment",
] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const BADGE_IDS = [
  "first_archive",
  "verified_contributor",
  "archive_pillar",
  "errata_spotter",
  "solution_sharer",
  "request_fulfiller",
  "trusted_helper",
  "course_steward",
] as const;
export type BadgeId = (typeof BADGE_IDS)[number];

export interface BadgeCatalogItem {
  id: BadgeId;
  name: string;
  description: string;
  criteria: string;
  icon: string;
  sortOrder: number;
}

export const BADGE_CATALOG: readonly BadgeCatalogItem[] = [
  {
    id: "first_archive",
    name: "First Sheet",
    description: "Published your first Study Resource to the archive.",
    criteria: "Upload 1 non-taken-down Study Resource",
    icon: "file-text",
    sortOrder: 1,
  },
  {
    id: "verified_contributor",
    name: "Verified Archivist",
    description: "Had a Study Resource reviewed and marked Verified.",
    criteria: "Have 1 Verified Study Resource",
    icon: "shield-check",
    sortOrder: 2,
  },
  {
    id: "archive_pillar",
    name: "Keystone Contributor",
    description: "Built a lasting shelf of verified papers and notes.",
    criteria: "Have 5 or more Verified Study Resources",
    icon: "landmark",
    sortOrder: 3,
  },
  {
    id: "errata_spotter",
    name: "Errata Spotter",
    description: "Flagged corrections or typos in exams and study notes.",
    criteria: "Post 1 errata comment or Course Post",
    icon: "search-check",
    sortOrder: 4,
  },
  {
    id: "solution_sharer",
    name: "Solution Sharer",
    description: "Contributed a solution marked helpful by the archive.",
    criteria: "Have 1 Discussion Comment marked accepted solution",
    icon: "check-circle-2",
    sortOrder: 5,
  },
  {
    id: "request_fulfiller",
    name: "Gap Filler",
    description: "Closed a missing-exam or Study Resource request.",
    criteria: "Fulfill 1 Resource request Course Post",
    icon: "package-check",
    sortOrder: 6,
  },
  {
    id: "trusted_helper",
    name: "Reading Room Helper",
    description: "Earned steady upvotes on helpful discussions and Q&A.",
    criteria: "Receive 10 or more upvotes across comments and posts",
    icon: "bookmark-check",
    sortOrder: 7,
  },
  {
    id: "course_steward",
    name: "Course Steward",
    description: "Trusted to verify Study Resources and moderate threads.",
    criteria: "Hold Moderator or Admin role",
    icon: "key-round",
    sortOrder: 8,
  },
] as const;

export type AvatarSlotKey =
  | "backdrop"
  | "cloakColor"
  | "eyes"
  | "headwear"
  | "prop"
  | "pin";

export interface AvatarItemRule {
  id: string;
  requiredBadge: BadgeId | null;
}

export const AVATAR_UNLOCK_RULES: Record<
  AvatarSlotKey,
  readonly AvatarItemRule[]
> = {
  backdrop: [
    { id: "paper", requiredBadge: null },
    { id: "stone", requiredBadge: null },
    { id: "teal_wash", requiredBadge: "first_archive" },
    { id: "ochre_wash", requiredBadge: "solution_sharer" },
    { id: "sage_grid", requiredBadge: "archive_pillar" },
    { id: "ink_slate", requiredBadge: "course_steward" },
  ],
  cloakColor: [
    { id: "teal", requiredBadge: null },
    { id: "slate", requiredBadge: null },
    { id: "ochre", requiredBadge: null },
    { id: "forest", requiredBadge: "verified_contributor" },
    { id: "burgundy", requiredBadge: "errata_spotter" },
    { id: "midnight", requiredBadge: "trusted_helper" },
  ],
  eyes: [
    { id: "calm", requiredBadge: null },
    { id: "dots", requiredBadge: null },
    { id: "arch", requiredBadge: null },
    { id: "glasses", requiredBadge: "verified_contributor" },
    { id: "focused", requiredBadge: "request_fulfiller" },
  ],
  headwear: [
    { id: "none", requiredBadge: null },
    { id: "cap", requiredBadge: "first_archive" },
    { id: "bookmark_band", requiredBadge: "errata_spotter" },
    { id: "mortarboard", requiredBadge: "archive_pillar" },
    { id: "quill_beret", requiredBadge: "solution_sharer" },
    { id: "laurel_clip", requiredBadge: "course_steward" },
  ],
  prop: [
    { id: "none", requiredBadge: null },
    { id: "sheet", requiredBadge: "first_archive" },
    { id: "pencil", requiredBadge: "errata_spotter" },
    { id: "open_book", requiredBadge: "solution_sharer" },
    { id: "lantern", requiredBadge: "request_fulfiller" },
    { id: "stamp", requiredBadge: "trusted_helper" },
    { id: "key", requiredBadge: "course_steward" },
  ],
  pin: [
    { id: "none", requiredBadge: null },
    ...BADGE_IDS.map((id) => ({ id, requiredBadge: id })),
  ],
};

export const DEFAULT_AVATAR_CONFIG = {
  backdrop: "paper",
  cloakColor: "teal",
  eyes: "calm",
  headwear: "none",
  prop: "none",
  pin: "none",
} as const;

export const avatarConfigSchema = z
  .object({
    backdrop: z.enum([
      "paper",
      "stone",
      "teal_wash",
      "ochre_wash",
      "sage_grid",
      "ink_slate",
    ]),
    cloakColor: z.enum([
      "teal",
      "slate",
      "ochre",
      "forest",
      "burgundy",
      "midnight",
    ]),
    eyes: z.enum(["calm", "dots", "arch", "glasses", "focused"]),
    headwear: z.enum([
      "none",
      "cap",
      "bookmark_band",
      "mortarboard",
      "quill_beret",
      "laurel_clip",
    ]),
    prop: z.enum([
      "none",
      "sheet",
      "pencil",
      "open_book",
      "lantern",
      "stamp",
      "key",
    ]),
    pin: z.enum(["none", ...BADGE_IDS]),
  })
  .strict();

export type AvatarConfig = z.infer<typeof avatarConfigSchema>;

export function findLockedAvatarSelections(
  config: AvatarConfig,
  earnedBadgeIds: ReadonlySet<string>
): Array<{ slot: AvatarSlotKey; itemId: string; requiredBadge: BadgeId }> {
  const locked: Array<{
    slot: AvatarSlotKey;
    itemId: string;
    requiredBadge: BadgeId;
  }> = [];
  const slots = Object.keys(AVATAR_UNLOCK_RULES) as AvatarSlotKey[];

  for (const slot of slots) {
    const selectedId = config[slot];
    const rule = AVATAR_UNLOCK_RULES[slot].find((item) => item.id === selectedId);
    if (rule?.requiredBadge && !earnedBadgeIds.has(rule.requiredBadge)) {
      locked.push({
        slot,
        itemId: selectedId,
        requiredBadge: rule.requiredBadge,
      });
    }
  }
  return locked;
}

export function normalizeAvatarConfig(raw: unknown): AvatarConfig {
  const parsed = avatarConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return { ...DEFAULT_AVATAR_CONFIG };
}

export const createResourceCommentSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1, "Comment cannot be empty")
      .max(2000, "Comment must be at most 2000 characters"),
    parentId: z.string().uuid("Invalid parent comment id").nullable().optional(),
    pageNo: z
      .number()
      .int("Page number must be a whole number")
      .min(1, "Page number must be at least 1")
      .max(2000, "Page number is too large")
      .nullable()
      .optional(),
    tag: z.enum(COMMENT_TAGS).default("general"),
  })
  .strict();

export const createCoursePostSchema = z
  .object({
    type: z.enum(COURSE_POST_TYPES),
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(140, "Title must be at most 140 characters"),
    body: z
      .string()
      .trim()
      .min(5, "Details must be at least 5 characters")
      .max(4000, "Details must be at most 4000 characters"),
    linkedResourceId: z
      .string()
      .uuid("Invalid linked resource id")
      .nullable()
      .optional(),
    linkedPageNo: z
      .number()
      .int()
      .min(1)
      .max(2000)
      .nullable()
      .optional(),
    requestedAcademicYear: z
      .string()
      .trim()
      .max(20)
      .nullable()
      .optional()
      .transform((value, ctx) => {
        if (!value) return null;
        const normalized = normalizeAcademicYear(value);
        if (!normalized) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Invalid academic year (use e.g. 2024/25 or 2024)",
          });
          return z.NEVER;
        }
        return normalized;
      }),
    requestedSemester: z.enum(SEMESTERS).nullable().optional(),
    requestedExamType: z.enum(EXAM_TYPES).nullable().optional(),
  })
  .strict();

export const createCoursePostCommentSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1, "Reply cannot be empty")
      .max(2000, "Reply must be at most 2000 characters"),
    parentId: z.string().uuid("Invalid parent comment id").nullable().optional(),
  })
  .strict();

export const fulfillPostSchema = z
  .object({
    resourceId: z.string().uuid("Invalid Study Resource id"),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    bio: z
      .string()
      .trim()
      .max(280, "Bio must be at most 280 characters")
      .nullable()
      .optional(),
    displayTag: z
      .string()
      .trim()
      .max(40, "Display tag must be at most 40 characters")
      .nullable()
      .optional(),
    avatarConfig: avatarConfigSchema.optional(),
  })
  .strict();

export const createCommunityReportSchema = z
  .object({
    targetType: z.enum([
      "resource_comment",
      "course_post",
      "course_post_comment",
    ]),
    targetId: z.string().uuid("Invalid target id"),
    reason: z
      .string()
      .trim()
      .min(1, "Reason is required")
      .max(120, "Reason must be at most 120 characters"),
    details: z
      .string()
      .trim()
      .max(1000, "Details must be at most 1000 characters")
      .nullable()
      .optional(),
  })
  .strict();

export function firstZodError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid request body";
}
