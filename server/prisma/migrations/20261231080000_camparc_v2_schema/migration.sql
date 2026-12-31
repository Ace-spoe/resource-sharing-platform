BEGIN;

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('ingest_resource', 'extract_topics', 'embed_resource');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('pending', 'running', 'completed', 'failed');

-- AlterTable courses: cache invalidation version counter
ALTER TABLE "courses"
ADD COLUMN "ai_content_version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable resources: lightweight ingestion tracking
ALTER TABLE "resources"
ADD COLUMN "page_count" INTEGER,
ADD COLUMN "ingestion_status" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN "ingestion_error" TEXT,
ADD COLUMN "indexed_at" TIMESTAMPTZ(6);

-- CreateTable jobs (durable Postgres queue surviving free-tier sleeps)
CREATE TABLE "jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "JobType" NOT NULL,
    "resource_id" UUID,
    "course_id" UUID,
    "status" "JobStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "last_error" TEXT,
    "payload" JSONB,
    "idempotency_key" TEXT,
    "locked_at" TIMESTAMPTZ(6),
    "run_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "jobs_idempotency_key_key" ON "jobs"("idempotency_key");
CREATE INDEX "jobs_status_run_after_idx" ON "jobs"("status", "run_after");
CREATE INDEX "jobs_resource_id_idx" ON "jobs"("resource_id");

ALTER TABLE "jobs" ADD CONSTRAINT "jobs_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable resource_pages with generated tsvector + GIN index
CREATE TABLE "resource_pages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resource_id" UUID NOT NULL,
    "page_no" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "extraction_method" TEXT NOT NULL DEFAULT 'text',
    "ocr_confidence" DOUBLE PRECISION,
    "needs_review" BOOLEAN NOT NULL DEFAULT false,
    "review_note" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce("text", ''))) STORED,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_pages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "resource_pages_resource_id_page_no_key" ON "resource_pages"("resource_id", "page_no");
CREATE INDEX "resource_pages_needs_review_idx" ON "resource_pages"("needs_review");
CREATE INDEX "resource_pages_search_vector_idx" ON "resource_pages" USING GIN ("search_vector");

ALTER TABLE "resource_pages" ADD CONSTRAINT "resource_pages_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "resource_pages" ADD CONSTRAINT "resource_pages_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- CreateTable chunks with tsvector + GIN and zero-extension float array fallback
CREATE TABLE "chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resource_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "page_no" INTEGER NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding_floats" DOUBLE PRECISION[] NOT NULL DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "search_vector" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce("text", ''))) STORED,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chunks_resource_id_page_no_chunk_index_key" ON "chunks"("resource_id", "page_no", "chunk_index");
CREATE INDEX "chunks_course_id_resource_id_idx" ON "chunks"("course_id", "resource_id");
CREATE INDEX "chunks_search_vector_idx" ON "chunks" USING GIN ("search_vector");

ALTER TABLE "chunks" ADD CONSTRAINT "chunks_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Optionally enable pgvector + vector(768) column when the extension is available
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
        CREATE EXTENSION IF NOT EXISTS vector;
        ALTER TABLE "chunks" ADD COLUMN IF NOT EXISTS "embedding" vector(768);
        CREATE INDEX IF NOT EXISTS "chunks_embedding_hnsw_idx"
            ON "chunks" USING hnsw ("embedding" vector_cosine_ops);
    ELSE
        RAISE NOTICE 'pgvector extension not available; skipping chunks.embedding vector(768) column. Runtime retrieval will use tsvector + embedding_floats fallback.';
    END IF;
END $$;

-- CreateTable topics
CREATE TABLE "topics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "course_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "topics_course_id_slug_key" ON "topics"("course_id", "slug");
CREATE INDEX "topics_course_id_approved_idx" ON "topics"("course_id", "approved");

ALTER TABLE "topics" ADD CONSTRAINT "topics_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable questions
CREATE TABLE "questions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "course_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "topic_id" UUID,
    "page_no" INTEGER NOT NULL,
    "question_number" TEXT,
    "text" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "academic_year" TEXT,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "questions_resource_id_page_no_content_hash_key" ON "questions"("resource_id", "page_no", "content_hash");
CREATE INDEX "questions_course_id_topic_id_idx" ON "questions"("course_id", "topic_id");
CREATE INDEX "questions_course_id_approved_idx" ON "questions"("course_id", "approved");
CREATE INDEX "questions_resource_id_idx" ON "questions"("resource_id");

ALTER TABLE "questions" ADD CONSTRAINT "questions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "questions" ADD CONSTRAINT "questions_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "questions" ADD CONSTRAINT "questions_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
ALTER TABLE "questions" ADD CONSTRAINT "questions_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- CreateTable ai_usage
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_usage_user_id_day_feature_key" ON "ai_usage"("user_id", "day", "feature");

ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable ai_cache
CREATE TABLE "ai_cache" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cache_key" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "course_id" UUID,
    "content_version" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_cache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_cache_cache_key_key" ON "ai_cache"("cache_key");
CREATE INDEX "ai_cache_course_id_feature_idx" ON "ai_cache"("course_id", "feature");

ALTER TABLE "ai_cache" ADD CONSTRAINT "ai_cache_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT;
