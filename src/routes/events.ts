import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { getRunById, getEventsByRunId } from "../store/repos.js";
import { eventEmitter } from "../orchestrator/EventBus.js";
import type { RunEvent } from "../types.js";

export async function eventsRoutes(app: FastifyInstance) {
  // Get all events for a run (non-streaming)
  app.get(
    "/:id/events/history",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply
    ) => {
      const run = getRunById(request.params.id);
      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }

      const events = getEventsByRunId(request.params.id);
      return { events };
    }
  );

  // SSE stream for run events
  app.get(
    "/:id/events",
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply: FastifyReply
    ) => {
      const runId = request.params.id;
      const run = getRunById(runId);

      if (!run) {
        return reply.status(404).send({ error: "Run not found" });
      }

      // Set SSE headers
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });

      // Send existing events first
      const existingEvents = getEventsByRunId(runId);
      for (const event of existingEvents) {
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      }

      // Handler for new events
      const handler = (event: RunEvent) => {
        if (event.runId === runId) {
          reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);

          // Close stream if run completed/failed/cancelled
          if (
            event.type === "run_completed" ||
            event.type === "run_failed" ||
            event.type === "run_cancelled"
          ) {
            reply.raw.end();
          }
        }
      };

      eventEmitter.on("event", handler);

      // Cleanup on client disconnect
      request.raw.on("close", () => {
        eventEmitter.off("event", handler);
      });

      // Keep connection alive with heartbeat
      const heartbeat = setInterval(() => {
        reply.raw.write(": heartbeat\n\n");
      }, 15000);

      request.raw.on("close", () => {
        clearInterval(heartbeat);
      });
    }
  );
}

