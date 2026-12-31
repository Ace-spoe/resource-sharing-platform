import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient, Role } from "../generated/prisma/client.ts";
import { slugifyDepartment } from "../src/utils/validation.ts";

if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to seed the database when NODE_ENV=production.");
}

const databaseUrl = process.env.DATABASE_URL;
const seedUserPassword = process.env.SEED_USER_PASSWORD;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. Set it in server/.env.");
}

if (!seedUserPassword) {
  throw new Error(
    "SEED_USER_PASSWORD is required. Set a throwaway local development password."
  );
}

const pool = new Pool({ connectionString: databaseUrl, max: 2 });
const adapter = new PrismaPg(pool, { disposeExternalPool: true });
const prisma = new PrismaClient({ adapter });

const password = seedUserPassword;

async function main(): Promise<void> {
  const departmentInputs = [
    {
      name: "Computer Science",
      description: "Algorithms, systems, software engineering, and computing theory.",
    },
    {
      name: "Mathematics",
      description: "Calculus, linear algebra, probability, and discrete mathematics.",
    },
    {
      name: "Physics",
      description: "Classical mechanics, electromagnetism, and modern physics.",
    },
  ];

  const departmentsByName = new Map<string, string>();
  for (const dept of departmentInputs) {
    const slug = slugifyDepartment(dept.name);
    const saved = await prisma.department.upsert({
      where: { slug },
      update: { name: dept.name, description: dept.description },
      create: { name: dept.name, slug, description: dept.description },
    });
    departmentsByName.set(dept.name, saved.id);
  }

  const courses = [
    {
      code: "CSC101",
      title: "Introduction to Programming",
      primaryDepartment: "Computer Science",
      departments: ["Computer Science"],
    },
    {
      code: "CSC201",
      title: "Data Structures and Algorithms",
      primaryDepartment: "Computer Science",
      departments: ["Computer Science"],
    },
    {
      code: "CSC301",
      title: "Database Systems",
      primaryDepartment: "Computer Science",
      departments: ["Computer Science"],
    },
    {
      code: "MTH101",
      title: "Calculus I",
      primaryDepartment: "Mathematics",
      departments: ["Mathematics", "Computer Science"],
    },
    {
      code: "PHY101",
      title: "General Physics I",
      primaryDepartment: "Physics",
      departments: ["Physics"],
    },
  ];

  for (const course of courses) {
    const savedCourse = await prisma.course.upsert({
      where: { code: course.code },
      update: { title: course.title, department: course.primaryDepartment },
      create: {
        code: course.code,
        title: course.title,
        department: course.primaryDepartment,
      },
    });

    for (const deptName of course.departments) {
      const departmentId = departmentsByName.get(deptName);
      if (!departmentId) {
        throw new Error(`Missing seeded department: ${deptName}`);
      }
      await prisma.courseDepartment.upsert({
        where: {
          courseId_departmentId: {
            courseId: savedCourse.id,
            departmentId,
          },
        },
        update: {},
        create: {
          courseId: savedCourse.id,
          departmentId,
        },
      });
    }
  }

  const tags = [
    "midterm",
    "final",
    "lecture notes",
    "past exam",
    "revision",
    "lab",
  ];

  for (const name of tags) {
    await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const verifiedAt = new Date();

  const seedUsers = [
    {
      email: "seed.admin@example.test",
      name: "Local Seed Admin",
      role: Role.admin,
    },
    {
      email: "seed.mod@example.test",
      name: "Local Seed Moderator",
      role: Role.moderator,
    },
    {
      email: "seed.user@example.test",
      name: "Local Test User",
      role: Role.student,
    },
  ];

  const usersByEmail = new Map<string, string>();
  for (const u of seedUsers) {
    const saved = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        role: u.role,
        emailVerifiedAt: verifiedAt,
      },
      create: {
        name: u.name,
        email: u.email,
        role: u.role,
        password: passwordHash,
        emailVerifiedAt: verifiedAt,
      },
    });
    usersByEmail.set(u.email, saved.id);
  }

  const modUserId = usersByEmail.get("seed.mod@example.test");
  const csDepartmentId = departmentsByName.get("Computer Science");
  if (modUserId && csDepartmentId) {
    await prisma.moderatorScope.upsert({
      where: {
        userId_departmentId: {
          userId: modUserId,
          departmentId: csDepartmentId,
        },
      },
      update: {},
      create: {
        userId: modUserId,
        departmentId: csDepartmentId,
      },
    });
  }

  console.log(
    "Seeded 3 departments, 5 courses, 6 tags, 3 users, and CS moderator scope."
  );
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
