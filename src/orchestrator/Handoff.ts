import { CreateHandoffSchema, type CreateHandoff, type Handoff } from "../types.js";
import {
  createHandoff as storeHandoff,
  createEvent,
  getPendingHandoffsForAgent,
  markHandoffProcessed,
} from "../store/repos.js";
import { eventEmitter } from "./EventBus.js";

/**
 * Create a handoff message from one agent to another.
 * All handoffs go through the orchestrator.
 */
export function emitHandoff(runId: string, handoff: CreateHandoff): Handoff {
  // Validate handoff
  const parsed = CreateHandoffSchema.safeParse(handoff);
  if (!parsed.success) {
    throw new Error(`Invalid handoff: ${parsed.error.message}`);
  }

  // Store the handoff
  const stored = storeHandoff(runId, parsed.data);

  // Create an event for the handoff
  const event = createEvent(runId, "handoff", {
    handoffId: stored.id,
    from: stored.from,
    to: stored.to,
    type: stored.type,
    payload: stored.payload,
  });

  // Emit the event for SSE subscribers
  eventEmitter.emit("event", event);

  return stored;
}

/**
 * Get pending handoffs for an agent and mark them as being processed.
 */
export function consumeHandoffs(runId: string, agentRole: string): Handoff[] {
  const pending = getPendingHandoffsForAgent(runId, agentRole);

  // Mark each as processed
  for (const handoff of pending) {
    markHandoffProcessed(handoff.id);
  }

  return pending;
}

/**
 * Format handoffs into a context string for agent prompts.
 */
export function formatHandoffsForContext(handoffs: Handoff[]): string {
  if (handoffs.length === 0) {
    return "";
  }

  const lines = ["## Pending Messages from Other Agents\n"];

  for (const h of handoffs) {
    lines.push(`### From: ${h.from}`);
    lines.push(`Type: ${h.type}`);

    if (h.payload.task) {
      lines.push(`Task: ${h.payload.task}`);
    }
    if (h.payload.result !== undefined) {
      lines.push(`Result: ${JSON.stringify(h.payload.result, null, 2)}`);
    }
    if (h.payload.error) {
      lines.push(`Error: ${h.payload.error}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

