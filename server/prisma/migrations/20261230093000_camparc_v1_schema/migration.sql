BEGIN;

DO $$
DECLARE
    unsupported_role TEXT;
BEGIN
    SELECT "role"
    INTO unsupported_role
    FROM "users"
    WHERE "role" NOT IN ('user', 'student', 'moderator', 'admin')
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Cannot migrate users.role: unsupported legacy value "%". Resolve unsupported values and retry.', unsupported_role;
    END IF;
END $$;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('student', 'moderator', 'admin');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('unverified', 'verified', 'taken_down');

-- CreateEnum
CREATE TYPE "Semester" AS ENUM ('semester_1', 'semester_2', 'summer');

-- CreateEnum
CREATE TYPE "ExamType" AS ENUM ('midterm', 'final', 'quiz', 'assignment', 'other');

-- CreateEnum
CREATE TYPE "AlumniRequestStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('open', 'resolved', 'dismissed');

-- Migrate users.role in place without dropping existing data
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_role_check";
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users"
ALTER COLUMN "role" TYPE "Role"
USING (
    CASE "role"
        WHEN 'user' THEN 'student'::"Role"
        WHEN 'student' THEN 'student'::"Role"
        WHEN 'moderator' THEN 'moderator'::"Role"
        WHEN 'admin' THEN 'admin'::"Role"
    END
);
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'student'::"Role";

-- AlterTable users: add v1 auth & alumni columns
ALTER TABLE "users"
ADD COLUMN "backup_email" TEXT,
ADD COLUMN "email_verified_at" TIMESTAMPTZ(6),
ADD COLUMN "graduation_year" INTEGER,
ADD COLUMN "is_alumnus" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable courses: keep department column as nullable legacy fallback
ALTER TABLE "courses" ALTER COLUMN "department" DROP NOT NULL;

-- CreateTable departments
CREATE TABLE "departments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable course_departments
CREATE TABLE "course_departments" (
    "course_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,

    CONSTRAINT "course_departments_pkey" PRIMARY KEY ("course_id","department_id")
);

-- CreateIndex for departments
CREATE UNIQUE INDEX "departments_name_key" ON "departments"("name");
CREATE UNIQUE INDEX "departments_slug_key" ON "departments"("slug");

-- Backfill departments and course_departments from existing courses.department values
INSERT INTO "departments" ("name", "slug")
SELECT DISTINCT
    btrim("department") AS "name",
    btrim(regexp_replace(lower(btrim("department")), '[^a-z0-9]+', '-', 'g'), '-') AS "slug"
FROM "courses"
WHERE "department" IS NOT NULL
  AND btrim("department") <> ''
  AND btrim(regexp_replace(lower(btrim("department")), '[^a-z0-9]+', '-', 'g'), '-') <> ''
ON CONFLICT DO NOTHING;

INSERT INTO "course_departments" ("course_id", "department_id")
SELECT c."id", d."id"
FROM "courses" c
INNER JOIN "departments" d
  ON d."name" = btrim(c."department")
  OR d."slug" = btrim(regexp_replace(lower(btrim(c."department")), '[^a-z0-9]+', '-', 'g'), '-')
WHERE c."department" IS NOT NULL
  AND btrim(c."department") <> ''
ON CONFLICT DO NOTHING;

-- AlterTable resources: add archive, deduplication, verification, and takedown columns
ALTER TABLE "resources"
ADD COLUMN "academic_year" TEXT,
ADD COLUMN "content_hash" TEXT,
ADD COLUMN "exam_type" "ExamType",
ADD COLUMN "file_size" INTEGER,
ADD COLUMN "mime_type" TEXT,
ADD COLUMN "original_filename" TEXT,
ADD COLUMN "semester" "Semester",
ADD COLUMN "takedown_reason" TEXT,
ADD COLUMN "taken_down_at" TIMESTAMPTZ(6),
ADD COLUMN "taken_down_by_id" UUID,
ADD COLUMN "teacher_name" TEXT,
ADD COLUMN "verification_status" "VerificationStatus" NOT NULL DEFAULT 'unverified',
ADD COLUMN "verified_at" TIMESTAMPTZ(6),
ADD COLUMN "verified_by_id" UUID;

-- CreateTable moderator_scopes
CREATE TABLE "moderator_scopes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "department_id" UUID,
    "course_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderator_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable email_verification_codes
CREATE TABLE "email_verification_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable alumni_requests
CREATE TABLE "alumni_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "graduation_year" INTEGER NOT NULL,
    "department_id" UUID,
    "note" TEXT,
    "status" "AlumniRequestStatus" NOT NULL DEFAULT 'pending',
    "reviewed_by_id" UUID,
    "review_note" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alumni_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable reports
CREATE TABLE "reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resource_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'open',
    "resolved_by_id" UUID,
    "resolution_note" TEXT,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "moderator_scopes_user_id_department_id_key" ON "moderator_scopes"("user_id", "department_id");
CREATE UNIQUE INDEX "moderator_scopes_user_id_course_id_key" ON "moderator_scopes"("user_id", "course_id");
CREATE INDEX "email_verification_codes_user_id_created_at_idx" ON "email_verification_codes"("user_id", "created_at");
CREATE INDEX "alumni_requests_status_created_at_idx" ON "alumni_requests"("status", "created_at");
CREATE INDEX "reports_status_created_at_idx" ON "reports"("status", "created_at");
CREATE INDEX "reports_resource_id_idx" ON "reports"("resource_id");
CREATE UNIQUE INDEX "resources_content_hash_key" ON "resources"("content_hash");
CREATE INDEX "resources_course_id_academic_year_semester_idx" ON "resources"("course_id", "academic_year", "semester");
CREATE INDEX "resources_verification_status_idx" ON "resources"("verification_status");

-- AddForeignKey
ALTER TABLE "course_departments" ADD CONSTRAINT "course_departments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_departments" ADD CONSTRAINT "course_departments_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "moderator_scopes" ADD CONSTRAINT "moderator_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "moderator_scopes" ADD CONSTRAINT "moderator_scopes_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "moderator_scopes" ADD CONSTRAINT "moderator_scopes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "resources" ADD CONSTRAINT "resources_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "resources" ADD CONSTRAINT "resources_taken_down_by_id_fkey" FOREIGN KEY ("taken_down_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "email_verification_codes" ADD CONSTRAINT "email_verification_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "alumni_requests" ADD CONSTRAINT "alumni_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "alumni_requests" ADD CONSTRAINT "alumni_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "alumni_requests" ADD CONSTRAINT "alumni_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "reports" ADD CONSTRAINT "reports_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reports" ADD CONSTRAINT "reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

COMMIT;
