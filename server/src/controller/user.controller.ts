import { getDefaultPrisma, type PrismaClient } from "../db/prisma";

export async function getUserData(
  id: string,
  prisma: PrismaClient = getDefaultPrisma()
) {
  return prisma.user.findUnique({
    where: { id },
    omit: { password: true },
  });
}
