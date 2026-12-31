import type { JobStatus, JobType, Prisma } from "../../generated/prisma/client.ts";

export const DEFAULT_STALE_LOCK_MS = 5 * 60 * 1000;
export const DEFAULT_BASE_BACKOFF_MS = 10_000;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_POLL_INTERVAL_MS = 5_000;
const MAX_ERROR_LENGTH = 1_000;
const MAX_CLAIM_RETRIES = 5;

export interface JobRecord {
  id: string;
  type: JobType;
  resourceId: string | null;
  courseId: string | null;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  payload: Prisma.JsonValue | null;
  idempotencyKey: string | null;
  lockedAt: Date | null;
  runAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobQueueClient {
  job: {
    findUnique: (args: {
      where: { id: string } | { idempotencyKey: string };
    }) => Promise<JobRecord | null>;
    findFirst: (args: {
      where: {
        OR: Array<
          | { status: "pending"; runAfter: { lte: Date } }
          | { status: "running"; lockedAt: { lt: Date } }
        >;
        type?: { in: JobType[] };
      };
      orderBy: Array<{ runAfter: "asc" } | { createdAt: "asc" }>;
    }) => Promise<JobRecord | null>;
    create: (args: {
      data: {
        type: JobType;
        resourceId?: string | null;
        courseId?: string | null;
        payload?: Prisma.InputJsonValue;
        idempotencyKey?: string | null;
        maxAttempts: number;
        runAfter: Date;
      };
    }) => Promise<JobRecord>;
    updateMany: (args: {
      where: {
        id: string;
        status: JobStatus;
        attempts: number;
        runAfter?: { lte: Date };
        lockedAt?: { lt: Date };
      };
      data: {
        status: "running";
        lockedAt: Date;
        attempts: { increment: number };
      };
    }) => Promise<{ count: number }>;
    update: (args: {
      where: { id: string };
      data: {
        status?: JobStatus;
        lockedAt?: Date | null;
        lastError?: string | null;
        runAfter?: Date;
      };
    }) => Promise<JobRecord>;
  };
  resource?: {
    findUnique: (args: {
      where: { id: string };
      select: { verificationStatus: true };
    }) => Promise<{ verificationStatus: string } | null>;
  };
}

export interface EnqueueJobInput {
  type: JobType;
  resourceId?: string | null;
  courseId?: string | null;
  payload?: Prisma.InputJsonValue;
  idempotencyKey?: string | null;
  maxAttempts?: number;
  runAfter?: Date;
  skipIfTakenDown?: boolean;
}

export interface ClaimNextJobOptions {
  now?: Date;
  staleLockMs?: number;
  types?: JobType[];
}

export interface FailJobOptions {
  now?: Date;
  baseBackoffMs?: number;
}

export type JobHandler = (job: JobRecord) => Promise<void>;
export type JobHandlers = Partial<Record<JobType, JobHandler>>;

export interface ProcessNextJobResult {
  processed: boolean;
  jobId?: string;
  status?: JobStatus;
  error?: string;
}

export interface JobWorkerLogger {
  error: (message: string, meta?: Record<string, unknown>) => void;
}

export interface JobWorkerOptions extends ClaimNextJobOptions {
  prisma: JobQueueClient;
  handlers: JobHandlers;
  pollIntervalMs?: number;
  baseBackoffMs?: number;
  logger?: JobWorkerLogger;
}

export interface JobWorker {
  stop: () => void;
  tick: () => Promise<void>;
}

function truncateError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message || error.name
      : typeof error === "string"
        ? error
        : String(error);
  const compact = raw.replace(/\s+/g, " ").trim() || "Unknown job error";
  return compact.length > MAX_ERROR_LENGTH
    ? `${compact.slice(0, MAX_ERROR_LENGTH)}...`
    : compact;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    Boolean(error) &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Enqueues a durable Postgres job. If idempotencyKey already exists, returns
 * the existing job instead of throwing a unique constraint error.
 * Skips enqueue and returns null when the linked resource is taken_down.
 */
export async function enqueueJob(
  prisma: JobQueueClient,
  input: EnqueueJobInput
): Promise<JobRecord | null> {
  const skipIfTakenDown = input.skipIfTakenDown ?? true;
  if (skipIfTakenDown && input.resourceId && prisma.resource) {
    const resource = await prisma.resource.findUnique({
      where: { id: input.resourceId },
      select: { verificationStatus: true },
    });
    if (resource?.verificationStatus === "taken_down") {
      return null;
    }
  }

  if (input.idempotencyKey) {
    const existing = await prisma.job.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
  }

  const maxAttempts =
    typeof input.maxAttempts === "number" && input.maxAttempts >= 1
      ? Math.floor(input.maxAttempts)
      : DEFAULT_MAX_ATTEMPTS;

  try {
    return await prisma.job.create({
      data: {
        type: input.type,
        resourceId: input.resourceId ?? null,
        courseId: input.courseId ?? null,
        ...(input.payload !== undefined ? { payload: input.payload } : {}),
        idempotencyKey: input.idempotencyKey ?? null,
        maxAttempts,
        runAfter: input.runAfter ?? new Date(),
      },
    });
  } catch (error) {
    if (input.idempotencyKey && isUniqueViolation(error)) {
      const existing = await prisma.job.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existing) return existing;
    }
    throw error;
  }
}

/**
 * Claims the next due pending job or stale running job using an optimistic
 * conditional update so concurrent workers cannot double-claim the same row.
 */
export async function claimNextJob(
  prisma: JobQueueClient,
  options: ClaimNextJobOptions = {}
): Promise<JobRecord | null> {
  const now = options.now ?? new Date();
  const staleLockMs = options.staleLockMs ?? DEFAULT_STALE_LOCK_MS;
  const staleBefore = new Date(now.getTime() - staleLockMs);

  const where: {
    OR: Array<
      | { status: "pending"; runAfter: { lte: Date } }
      | { status: "running"; lockedAt: { lt: Date } }
    >;
    type?: { in: JobType[] };
  } = {
    OR: [
      { status: "pending", runAfter: { lte: now } },
      { status: "running", lockedAt: { lt: staleBefore } },
    ],
  };

  if (options.types && options.types.length > 0) {
    where.type = { in: options.types };
  }

  for (let attempt = 0; attempt < MAX_CLAIM_RETRIES; attempt++) {
    const candidate = await prisma.job.findFirst({
      where,
      orderBy: [{ runAfter: "asc" }, { createdAt: "asc" }],
    });
    if (!candidate) return null;

    const claimWhere =
      candidate.status === "pending"
        ? {
            id: candidate.id,
            status: "pending" as const,
            attempts: candidate.attempts,
            runAfter: { lte: now },
          }
        : {
            id: candidate.id,
            status: "running" as const,
            attempts: candidate.attempts,
            lockedAt: { lt: staleBefore },
          };

    const result = await prisma.job.updateMany({
      where: claimWhere,
      data: {
        status: "running",
        lockedAt: now,
        attempts: { increment: 1 },
      },
    });

    if (result.count === 1) {
      return await prisma.job.findUnique({ where: { id: candidate.id } });
    }
  }

  return null;
}

export async function completeJob(
  prisma: JobQueueClient,
  jobId: string
): Promise<JobRecord> {
  return await prisma.job.update({
    where: { id: jobId },
    data: {
      status: "completed",
      lockedAt: null,
      lastError: null,
    },
  });
}

export async function failJob(
  prisma: JobQueueClient,
  job: Pick<JobRecord, "id" | "attempts" | "maxAttempts">,
  error: unknown,
  options: FailJobOptions = {}
): Promise<JobRecord> {
  const now = options.now ?? new Date();
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const lastError = truncateError(error);

  if (job.attempts >= job.maxAttempts) {
    return await prisma.job.update({
      where: { id: job.id },
      data: {
        status: "failed",
        lockedAt: null,
        lastError,
      },
    });
  }

  const backoffMs = baseBackoffMs * 2 ** Math.max(0, job.attempts - 1);
  return await prisma.job.update({
    where: { id: job.id },
    data: {
      status: "pending",
      lockedAt: null,
      lastError,
      runAfter: new Date(now.getTime() + backoffMs),
    },
  });
}

export async function processNextJob(
  prisma: JobQueueClient,
  handlers: JobHandlers,
  options: ClaimNextJobOptions & FailJobOptions = {}
): Promise<ProcessNextJobResult> {
  const job = await claimNextJob(prisma, options);
  if (!job) {
    return { processed: false };
  }

  const handler = handlers[job.type];
  if (!handler) {
    const errorMessage = `No handler registered for job type "${job.type}".`;
    const updated = await failJob(prisma, job, errorMessage, options);
    return {
      processed: true,
      jobId: job.id,
      status: updated.status,
      error: errorMessage,
    };
  }

  try {
    await handler(job);
    const updated = await completeJob(prisma, job.id);
    return {
      processed: true,
      jobId: job.id,
      status: updated.status,
    };
  } catch (error) {
    const errorMessage = truncateError(error);
    const updated = await failJob(prisma, job, error, options);
    return {
      processed: true,
      jobId: job.id,
      status: updated.status,
      error: errorMessage,
    };
  }
}

export function startJobWorker(options: JobWorkerOptions): JobWorker {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  let stopped = false;
  let inFlight = false;

  async function tick(): Promise<void> {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      await processNextJob(options.prisma, options.handlers, {
        staleLockMs: options.staleLockMs,
        types: options.types,
        baseBackoffMs: options.baseBackoffMs,
      });
    } catch (error) {
      options.logger?.error("Job worker tick failed", {
        error: truncateError(error),
      });
    } finally {
      inFlight = false;
    }
  }

  const timer = setInterval(() => {
    void tick();
  }, pollIntervalMs);
  timer.unref?.();

  return {
    stop(): void {
      stopped = true;
      clearInterval(timer);
    },
    tick,
  };
}
