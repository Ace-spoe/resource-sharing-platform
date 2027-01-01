BEGIN;

-- CreateEnum
CREATE TYPE "CommentTag" AS ENUM ('general', 'clarification', 'errata', 'solution');

-- CreateEnum
CREATE TYPE "CoursePostType" AS ENUM ('clarification', 'errata', 'solution', 'resource_request');

-- CreateEnum
CREATE TYPE "CoursePostStatus" AS ENUM ('open', 'answered', 'fulfilled', 'removed');

-- AlterTable users: optional contributor profile fields
ALTER TABLE "users"
ADD COLUMN "bio" TEXT,
ADD COLUMN "display_tag" TEXT,
ADD COLUMN "avatar_config" JSONB;

-- CreateTable resource_comments
CREATE TABLE "resource_comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resource_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "parent_id" UUID,
    "page_no" INTEGER,
    "body" TEXT NOT NULL,
    "tag" "CommentTag" NOT NULL DEFAULT 'general',
    "upvotes_count" INTEGER NOT NULL DEFAULT 0,
    "is_accepted_solution" BOOLEAN NOT NULL DEFAULT false,
    "is_removed" BOOLEAN NOT NULL DEFAULT false,
    "removed_reason" TEXT,
    "removed_by_id" UUID,
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "resource_comments_resource_id_created_at_idx" ON "resource_comments"("resource_id", "created_at");
CREATE INDEX "resource_comments_parent_id_idx" ON "resource_comments"("parent_id");
CREATE INDEX "resource_comments_author_id_idx" ON "resource_comments"("author_id");

ALTER TABLE "resource_comments" ADD CONSTRAINT "resource_comments_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "resource_comments" ADD CONSTRAINT "resource_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "resource_comments" ADD CONSTRAINT "resource_comments_removed_by_id_fkey" FOREIGN KEY ("removed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "resource_comments" ADD CONSTRAINT "resource_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "resource_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable resource_comment_votes
CREATE TABLE "resource_comment_votes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "comment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_comment_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "resource_comment_votes_comment_id_user_id_key" ON "resource_comment_votes"("comment_id", "user_id");
CREATE INDEX "resource_comment_votes_user_id_idx" ON "resource_comment_votes"("user_id");

ALTER TABLE "resource_comment_votes" ADD CONSTRAINT "resource_comment_votes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "resource_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "resource_comment_votes" ADD CONSTRAINT "resource_comment_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable course_posts
CREATE TABLE "course_posts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "course_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "type" "CoursePostType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "linked_resource_id" UUID,
    "linked_page_no" INTEGER,
    "requested_academic_year" TEXT,
    "requested_semester" "Semester",
    "requested_exam_type" "ExamType",
    "fulfilled_by_resource_id" UUID,
    "status" "CoursePostStatus" NOT NULL DEFAULT 'open',
    "upvotes_count" INTEGER NOT NULL DEFAULT 0,
    "comments_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "course_posts_course_id_status_created_at_idx" ON "course_posts"("course_id", "status", "created_at");
CREATE INDEX "course_posts_course_id_type_idx" ON "course_posts"("course_id", "type");
CREATE INDEX "course_posts_author_id_idx" ON "course_posts"("author_id");
CREATE INDEX "course_posts_linked_resource_id_idx" ON "course_posts"("linked_resource_id");
CREATE INDEX "course_posts_fulfilled_by_resource_id_idx" ON "course_posts"("fulfilled_by_resource_id");

ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_linked_resource_id_fkey" FOREIGN KEY ("linked_resource_id") REFERENCES "resources"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_fulfilled_by_resource_id_fkey" FOREIGN KEY ("fulfilled_by_resource_id") REFERENCES "resources"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- CreateTable course_post_comments
CREATE TABLE "course_post_comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "parent_id" UUID,
    "body" TEXT NOT NULL,
    "upvotes_count" INTEGER NOT NULL DEFAULT 0,
    "is_removed" BOOLEAN NOT NULL DEFAULT false,
    "removed_reason" TEXT,
    "removed_by_id" UUID,
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_post_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "course_post_comments_post_id_created_at_idx" ON "course_post_comments"("post_id", "created_at");
CREATE INDEX "course_post_comments_parent_id_idx" ON "course_post_comments"("parent_id");
CREATE INDEX "course_post_comments_author_id_idx" ON "course_post_comments"("author_id");

ALTER TABLE "course_post_comments" ADD CONSTRAINT "course_post_comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "course_posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_post_comments" ADD CONSTRAINT "course_post_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_post_comments" ADD CONSTRAINT "course_post_comments_removed_by_id_fkey" FOREIGN KEY ("removed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "course_post_comments" ADD CONSTRAINT "course_post_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "course_post_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable course_post_votes
CREATE TABLE "course_post_votes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_post_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "course_post_votes_post_id_user_id_key" ON "course_post_votes"("post_id", "user_id");
CREATE INDEX "course_post_votes_user_id_idx" ON "course_post_votes"("user_id");

ALTER TABLE "course_post_votes" ADD CONSTRAINT "course_post_votes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "course_posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_post_votes" ADD CONSTRAINT "course_post_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable course_post_comment_votes
CREATE TABLE "course_post_comment_votes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "comment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_post_comment_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "course_post_comment_votes_comment_id_user_id_key" ON "course_post_comment_votes"("comment_id", "user_id");
CREATE INDEX "course_post_comment_votes_user_id_idx" ON "course_post_comment_votes"("user_id");

ALTER TABLE "course_post_comment_votes" ADD CONSTRAINT "course_post_comment_votes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "course_post_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "course_post_comment_votes" ADD CONSTRAINT "course_post_comment_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable badges
CREATE TABLE "badges" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "criteria" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable user_badges
CREATE TABLE "user_badges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "badge_id" TEXT NOT NULL,
    "awarded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_badges_user_id_badge_id_key" ON "user_badges"("user_id", "badge_id");
CREATE INDEX "user_badges_user_id_idx" ON "user_badges"("user_id");

ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_badge_id_fkey" FOREIGN KEY ("badge_id") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AlterTable reports: support community targets cleanly while preserving existing resource reports
ALTER TABLE "reports"
ALTER COLUMN "resource_id" DROP NOT NULL,
ADD COLUMN "target_type" TEXT NOT NULL DEFAULT 'resource',
ADD COLUMN "resource_comment_id" UUID,
ADD COLUMN "course_post_id" UUID,
ADD COLUMN "course_post_comment_id" UUID;

CREATE INDEX "reports_target_type_status_idx" ON "reports"("target_type", "status");
CREATE INDEX "reports_resource_comment_id_idx" ON "reports"("resource_comment_id");
CREATE INDEX "reports_course_post_id_idx" ON "reports"("course_post_id");
CREATE INDEX "reports_course_post_comment_id_idx" ON "reports"("course_post_comment_id");

ALTER TABLE "reports" ADD CONSTRAINT "reports_resource_comment_id_fkey" FOREIGN KEY ("resource_comment_id") REFERENCES "resource_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reports" ADD CONSTRAINT "reports_course_post_id_fkey" FOREIGN KEY ("course_post_id") REFERENCES "course_posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reports" ADD CONSTRAINT "reports_course_post_comment_id_fkey" FOREIGN KEY ("course_post_comment_id") REFERENCES "course_post_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT;
