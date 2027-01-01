import { createAiAdapterFromEnv } from "./adapters/ai";
import { createApp } from "./app";
import { env } from "./config/env";
import { getDefaultPrisma } from "./db/prisma";
import { seedBadges } from "./services/badges";
import { extractTopicsForResource } from "./services/examInsights";
import {
  embedResourceChunks,
  ingestResourceById,
} from "./services/ingestion";
import { startJobWorker } from "./services/jobQueue";

async function start(): Promise<void> {
  const prisma = getDefaultPrisma();
  await prisma.$connect();
  try {
    await seedBadges(prisma);
  } catch (badgeSeedError) {
    console.error("Failed to seed archival badges:", badgeSeedError);
  }

  const ai = createAiAdapterFromEnv();
  const app = createApp({ prisma, ai });
  const server = app.listen(env.port, () => {
    console.log(
      `Server listening on port ${env.port} (AI: ${ai.isAvailable() ? ai.name : "disabled"})`
    );
  });

  const jobWorker = env.jobWorkerEnabled
    ? startJobWorker({
        prisma,
        pollIntervalMs: env.jobPollIntervalMs,
        handlers: {
          ingest_resource: async (job) => {
            if (!job.resourceId) return;
            await ingestResourceById(
              {
                prisma,
                ai,
                ocrConfidenceThreshold: env.aiOcrConfidenceThreshold,
              },
              job.resourceId
            );
          },
          extract_topics: async (job) => {
            if (!job.resourceId) return;
            await extractTopicsForResource({ prisma, ai }, job.resourceId);
          },
          embed_resource: async (job) => {
            if (!job.resourceId) return;
            await embedResourceChunks({ prisma, ai }, job.resourceId);
          },
        },
      })
    : null;

  let shutdownPromise: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    console.log(`Received ${signal}; shutting down.`);
    jobWorker?.stop();

    shutdownPromise = new Promise<void>((resolve) => {
      server.close(async (error) => {
        if (error) {
          console.error("Failed to close the HTTP server:", error);
          process.exitCode = 1;
        }

        try {
          await prisma.$disconnect();
        } catch (disconnectError) {
          console.error(
            "Failed to disconnect from the database:",
            disconnectError
          );
          process.exitCode = 1;
        }

        resolve();
      });
    });

    return shutdownPromise;
  };

  process.once("SIGINT", () => {
    shutdown("SIGINT").catch((error) => {
      console.error("Failed to shut down the server:", error);
      process.exitCode = 1;
    });
  });
  process.once("SIGTERM", () => {
    shutdown("SIGTERM").catch((error) => {
      console.error("Failed to shut down the server:", error);
      process.exitCode = 1;
    });
  });
}

start().catch(async (error) => {
  console.error("Failed to start the server:", error);

  try {
    await getDefaultPrisma().$disconnect();
  } catch (disconnectError) {
    console.error("Failed to disconnect from the database:", disconnectError);
  }

  process.exitCode = 1;
});
