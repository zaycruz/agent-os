import { FastifyInstance, FastifyRequest } from "fastify";
import { CreateWorkspaceSchema } from "../types.js";
import {
  createWorkspace,
  getAllWorkspaces,
  getWorkspaceById,
  deleteWorkspace,
} from "../store/repos.js";

export async function workspacesRoutes(app: FastifyInstance) {
  // List all workspaces
  app.get("/", async () => {
    const workspaces = getAllWorkspaces();
    return { workspaces };
  });

  // Get a single workspace
  app.get(
    "/:id",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const workspace = getWorkspaceById(request.params.id);
      if (!workspace) {
        return reply.status(404).send({ error: "Workspace not found" });
      }
      return workspace;
    }
  );

  // Create a workspace
  app.post("/", async (request, reply) => {
    const parsed = CreateWorkspaceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    const workspace = createWorkspace(parsed.data);
    return reply.status(201).send(workspace);
  });

  // Delete a workspace
  app.delete(
    "/:id",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const deleted = deleteWorkspace(request.params.id);
      if (!deleted) {
        return reply.status(404).send({ error: "Workspace not found" });
      }
      return reply.status(204).send();
    }
  );
}

