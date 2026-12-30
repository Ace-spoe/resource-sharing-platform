import type {
  Prisma,
  PrismaClient,
  VerificationStatus,
} from "../../generated/prisma/client.ts";
import type { AuthUser } from "../types/express";

export interface ModeratorScopeRecord {
  id: string;
  userId: string;
  departmentId: string | null;
  courseId: string | null;
  createdAt: Date;
  department: { id: string; name: string; slug: string } | null;
  course: { id: string; code: string; title: string } | null;
}

export interface ModeratorScopes {
  departmentIds: string[];
  courseIds: string[];
  scopes: ModeratorScopeRecord[];
}

export interface ResourceModerationAccess {
  allowed: boolean;
  resource: {
    id: string;
    courseId: string;
    verificationStatus: VerificationStatus;
  } | null;
}

export async function getModeratorScopes(
  prisma: PrismaClient,
  userId: string
): Promise<ModeratorScopes> {
  const scopes = await prisma.moderatorScope.findMany({
    where: { userId },
    include: {
      department: { select: { id: true, name: true, slug: true } },
      course: { select: { id: true, code: true, title: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const departmentIdSet = new Set<string>();
  const courseIdSet = new Set<string>();

  for (const scope of scopes) {
    if (scope.departmentId) departmentIdSet.add(scope.departmentId);
    if (scope.courseId) courseIdSet.add(scope.courseId);
  }

  return {
    departmentIds: [...departmentIdSet],
    courseIds: [...courseIdSet],
    scopes,
  };
}

export async function canModerateCourse(
  prisma: PrismaClient,
  user: AuthUser,
  courseId: string
): Promise<boolean> {
  if (user.role === "admin") {
    return true;
  }
  if (user.role !== "moderator") {
    return false;
  }

  const { courseIds, departmentIds } = await getModeratorScopes(prisma, user.id);

  if (courseIds.includes(courseId)) {
    return true;
  }
  if (departmentIds.length === 0) {
    return false;
  }

  const departmentMatch = await prisma.courseDepartment.findFirst({
    where: {
      courseId,
      departmentId: { in: departmentIds },
    },
    select: { courseId: true },
  });

  return departmentMatch !== null;
}

export async function canModerateResource(
  prisma: PrismaClient,
  user: AuthUser,
  resourceId: string
): Promise<ResourceModerationAccess> {
  const resource = await prisma.resource.findUnique({
    where: { id: resourceId },
    select: {
      id: true,
      courseId: true,
      verificationStatus: true,
    },
  });

  if (!resource) {
    return { allowed: false, resource: null };
  }

  const allowed = await canModerateCourse(prisma, user, resource.courseId);
  return { allowed, resource };
}

export function buildScopedResourceWhere(
  scopes: Pick<ModeratorScopes, "departmentIds" | "courseIds">
): Prisma.ResourceWhereInput {
  const conditions: Prisma.ResourceWhereInput[] = [];

  if (scopes.courseIds.length > 0) {
    conditions.push({ courseId: { in: scopes.courseIds } });
  }

  if (scopes.departmentIds.length > 0) {
    conditions.push({
      course: {
        departments: {
          some: {
            departmentId: { in: scopes.departmentIds },
          },
        },
      },
    });
  }

  if (conditions.length === 0) {
    // Ensure an unscoped moderator matches zero resources.
    return { id: { in: [] } };
  }

  return conditions.length === 1 ? conditions[0] : { OR: conditions };
}
