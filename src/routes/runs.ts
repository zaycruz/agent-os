import { FastifyInstance, FastifyRequest } from "fastify";
import { CreateRunSchema } from "../types.js";
import {
  createRun,
  getAllRuns,
  getRunById,
  updateRunStatus,
  getWorkspaceById,
  getTodosByRunId,
  getPullRequestsByRunId,
} from "../store/repos.js";
import { RunEngine } from "../orchestrator/RunEngine.js";

export async function runsRoutes(app: FastifyInstance) {
  // List all runs
  app.get("/", async () => {
    const runs = getAllRuns();
    return { runs };
  });

  // Get a single run
  app.get(
    "/:id",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const run = getRunById(request.params.id);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }
      return run;
    }
  );

  // Get todos for a run
  app.get(
    "/:id/todos",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const run = getRunById(request.params.id);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }
      const todos = getTodosByRunId(request.params.id);
      return { todos };
    }
  );

  // Get pull requests for a run
  app.get(
    "/:id/pull-requests",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const run = getRunById(request.params.id);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }
      const pullRequests = getPullRequestsByRunId(request.params.id);
      return { pullRequests };
    }
  );

  // Create a run
  app.post("/", async (request, reply) => {
    const parsed = CreateRunSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    // Validate workspace IDs exist
    for (const wsId of parsed.data.workspaceIds) {
      const ws = getWorkspaceById(wsId);
      if (!ws) {
        return reply.status(400).send({
          error: `Workspace not found: ${wsId}`,
        });
      }
    }

    // Validate agent role workspace assignments
    for (const role of parsed.data.agentRoles) {
      if (!parsed.data.workspaceIds.includes(role.workspaceId)) {
        return reply.status(400).send({
          error: `Agent role "${role.name}" references workspace "${role.workspaceId}" which is not in workspaceIds`,
        });
      }
    }

    const run = createRun(parsed.data);

    // Start the run asynchronously
    const engine = new RunEngine(run.id);
    engine.start().catch((err) => {
      app.log.error({ err, runId: run.id }, "Run engine failed");
    });

    return reply.status(201).send(run);
  });

  // Cancel a run
  app.post(
    "/:id/cancel",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const run = getRunById(request.params.id);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }

      if (run.status === "completed" || run.status === "cancelled") {
        return reply.status(400).send({
          error: `Cannot cancel run in status: ${run.status}`,
        });
      }

      updateRunStatus(request.params.id, "cancelled");
      return { message: "Run cancellation requested" };
    }
  );

  // Retry a failed run
  app.post(
    "/:id/retry",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const originalRun = getRunById(request.params.id);
      if (!originalRun) {
        return reply.status(404).send({ error: "Run not found" });
      }

      // Only allow retry for failed or cancelled runs
      if (originalRun.status !== "failed" && originalRun.status !== "cancelled") {
        return reply.status(400).send({
          error: `Can only retry failed or cancelled runs. Current status: ${originalRun.status}`,
        });
      }

      // Extract workspace IDs from agent roles
      const workspaceIds = [...new Set(originalRun.agentRoles.map((r) => r.workspaceId))];

      // Create a new run with the same parameters
      const newRun = createRun({
        goal: originalRun.goal,
        workspaceIds,
        agentRoles: originalRun.agentRoles,
      });

      // Start the new run asynchronously
      const engine = new RunEngine(newRun.id);
      engine.start().catch((err) => {
        app.log.error({ err, runId: newRun.id }, "Run engine failed");
      });

      return reply.status(201).send(newRun);
    }
  );
}

