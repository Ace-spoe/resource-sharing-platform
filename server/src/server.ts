import { createApp } from "./app";
import { env } from "./config/env";
import { getDefaultPrisma } from "./db/prisma";

async function start(): Promise<void> {
  const prisma = getDefaultPrisma();
  await prisma.$connect();

  const app = createApp({ prisma });
  const server = app.listen(env.port, () => {
    console.log(`Server listening on port ${env.port}`);
  });

  let shutdownPromise: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    console.log(`Received ${signal}; shutting down.`);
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
