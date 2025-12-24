import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  sandboxManager,
  isDockerAvailable,
} from "../docker/sandbox.js";
import { getRunById, getWorkspaceById } from "../store/repos.js";

const ExecCommandSchema = z.object({
  command: z.string().min(1),
  timeout: z.number().optional(),
});

export async function sandboxRoutes(app: FastifyInstance) {
  // Check if Docker is available
  app.get("/sandbox/status", async () => {
    const available = await isDockerAvailable();
    return {
      dockerAvailable: available,
      message: available
        ? "Docker is available for sandbox execution"
        : "Docker is not available - sandboxes will not work",
    };
  });

  // Start a sandbox for an agent in a run
  app.post(
    "/runs/:runId/agents/:agentRole/sandbox",
    async (
      request: FastifyRequest<{
        Params: { runId: string; agentRole: string };
        Body: { image?: string; env?: Record<string, string> };
      }>,
      reply
    ) => {
      const { runId, agentRole } = request.params;

      // Validate run exists
      const run = getRunById(runId);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }

      // Find agent role and its workspace
      const role = run.agentRoles.find((r) => r.name === agentRole);
      if (!role) {
        return reply.status(404).send({ error: "Agent role not found in run" });
      }

      const workspace = getWorkspaceById(role.workspaceId);
      if (!workspace) {
        return reply.status(404).send({ error: "Workspace not found" });
      }

      // Check Docker availability
      const dockerAvailable = await isDockerAvailable();
      if (!dockerAvailable) {
        return reply.status(503).send({
          error: "Docker is not available",
          message: "Sandbox execution requires Docker to be running",
        });
      }

      try {
        const body = request.body || {};
        const sandbox = await sandboxManager.create({
          runId,
          agentRole,
          workspacePath: workspace.absolutePath,
          image: body.image,
          env: body.env,
        });

        return reply.status(201).send({
          message: "Sandbox started",
          containerId: sandbox.getContainerId(),
          workspacePath: workspace.absolutePath,
        });
      } catch (error) {
        return reply.status(500).send({
          error: "Failed to start sandbox",
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  );

  // Execute a command in a sandbox
  app.post(
    "/runs/:runId/agents/:agentRole/sandbox/exec",
    async (
      request: FastifyRequest<{
        Params: { runId: string; agentRole: string };
      }>,
      reply
    ) => {
      const { runId, agentRole } = request.params;

      const parsed = ExecCommandSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Invalid request body",
          details: parsed.error.issues,
        });
      }

      const sandbox = sandboxManager.get(runId, agentRole);
      if (!sandbox) {
        return reply.status(404).send({
          error: "Sandbox not found",
          message: "Start a sandbox first with POST /runs/:runId/agents/:agentRole/sandbox",
        });
      }

      const isRunning = await sandbox.isRunning();
      if (!isRunning) {
        return reply.status(409).send({
          error: "Sandbox is not running",
          message: "The sandbox container has stopped",
        });
      }

      try {
        const result = await sandbox.exec(parsed.data.command, parsed.data.timeout);
        return {
          exitCode: result.exitCode,
          stdout: result.stdout,
          stderr: result.stderr,
        };
      } catch (error) {
        return reply.status(500).send({
          error: "Command execution failed",
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  );

  // Stop a sandbox
  app.delete(
    "/runs/:runId/agents/:agentRole/sandbox",
    async (
      request: FastifyRequest<{
        Params: { runId: string; agentRole: string };
      }>,
      reply
    ) => {
      const { runId, agentRole } = request.params;

      await sandboxManager.remove(runId, agentRole);
      return reply.status(204).send();
    }
  );

  // Get sandbox status for an agent
  app.get(
    "/runs/:runId/agents/:agentRole/sandbox",
    async (
      request: FastifyRequest<{
        Params: { runId: string; agentRole: string };
      }>,
      reply
    ) => {
      const { runId, agentRole } = request.params;

      const sandbox = sandboxManager.get(runId, agentRole);
      if (!sandbox) {
        return reply.status(404).send({
          error: "Sandbox not found",
          running: false,
        });
      }

      const isRunning = await sandbox.isRunning();
      return {
        running: isRunning,
        containerId: sandbox.getContainerId(),
      };
    }
  );
}

