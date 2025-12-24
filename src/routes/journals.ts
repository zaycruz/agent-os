import { FastifyInstance, FastifyRequest } from "fastify";
import { getJournalEntriesByAgent } from "../store/repos.js";

export async function journalsRoutes(app: FastifyInstance) {
  // Get journal entries for an agent role
  app.get(
    "/:role/journal",
    async (
      request: FastifyRequest<{
        Params: { role: string };
        Querystring: { limit?: string; type?: string };
      }>
    ) => {
      const { role } = request.params;
      const limit = request.query.limit
        ? parseInt(request.query.limit, 10)
        : 50;
      const type = request.query.type;

      const entries = getJournalEntriesByAgent(role, { limit, type });
      return { entries };
    }
  );
}

