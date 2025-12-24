import Fastify from "fastify";
import cors from "@fastify/cors";

import fastifyStatic from "@fastify/static";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";

import { workspacesRoutes } from "./routes/workspaces.js";
import { runsRoutes } from "./routes/runs.js";
import { eventsRoutes } from "./routes/events.js";
import { journalsRoutes } from "./routes/journals.js";
import { githubRoutes } from "./routes/github.js";
import { sandboxRoutes } from "./routes/sandbox.js";
import { planningRoutes } from "./routes/planning.js";
import { settingsRoutes } from "./routes/settings.js";
import { initDatabase } from "./store/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PORT = parseInt(process.env.PORT || "3000", 10);
const HOST = process.env.HOST || "0.0.0.0";

async function buildApp() {
  const isTest = process.env.NODE_ENV === "test" || process.env.VITEST;
  
  const app = Fastify({
    logger: isTest
      ? false
      : {
          level: process.env.LOG_LEVEL || "info",
          transport:
            process.env.NODE_ENV !== "production"
              ? { target: "pino-pretty", options: { colorize: true } }
              : undefined,
        },
  });

  // CORS
  await app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  // Health check
  app.get("/health", async () => {
    return { status: "ok", timestamp: new Date().toISOString() };
  });

  // API Routes
  await app.register(workspacesRoutes, { prefix: "/api/workspaces" });
  await app.register(runsRoutes, { prefix: "/api/runs" });
  await app.register(eventsRoutes, { prefix: "/api/runs" });
  await app.register(journalsRoutes, { prefix: "/api/agents" });
  await app.register(githubRoutes, { prefix: "/api" });
  await app.register(sandboxRoutes, { prefix: "/api" });
  await app.register(planningRoutes, { prefix: "/api" });
  await app.register(settingsRoutes, { prefix: "/api" });

  // Legacy routes (without /api prefix) for backward compatibility
  await app.register(workspacesRoutes, { prefix: "/workspaces" });
  await app.register(runsRoutes, { prefix: "/runs" });
  await app.register(eventsRoutes, { prefix: "/runs" });
  await app.register(journalsRoutes, { prefix: "/agents" });

  // Serve static UI files if they exist
  const uiDistPath = join(__dirname, "..", "ui", "dist");
  if (existsSync(uiDistPath)) {
    await app.register(fastifyStatic, {
      root: uiDistPath,
      prefix: "/",
    });

    // SPA fallback - serve index.html for client-side routes
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith("/api/")) {
        return reply.status(404).send({ error: "Not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}

async function main() {
  // Initialize database
  initDatabase();

  const app = await buildApp();

  try {
    await app.listen({ port: PORT, host: HOST });
    app.log.info(`Agent OS API running on http://${HOST}:${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();

export { buildApp };

