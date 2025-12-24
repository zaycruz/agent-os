import {
  createJournalEntry,
  getJournalEntriesByAgent,
} from "../store/repos.js";
import type { JournalEntry, CreateJournalEntry } from "../types.js";

/**
 * Add an entry to an agent's journal.
 */
export function addJournalEntry(entry: CreateJournalEntry): JournalEntry {
  return createJournalEntry(entry);
}

/**
 * Record a successful outcome.
 */
export function recordSuccess(
  agentRole: string,
  runId: string,
  summary: string,
  context: string,
  lesson?: string,
  tags: string[] = []
): JournalEntry {
  return addJournalEntry({
    agentRole,
    runId,
    type: "success",
    summary,
    context,
    lesson: lesson || "",
    tags: ["success", ...tags],
  });
}

/**
 * Record a failure.
 */
export function recordFailure(
  agentRole: string,
  runId: string,
  summary: string,
  context: string,
  lesson: string,
  tags: string[] = []
): JournalEntry {
  return addJournalEntry({
    agentRole,
    runId,
    type: "failure",
    summary,
    context,
    lesson,
    tags: ["failure", ...tags],
  });
}

/**
 * Record an insight or learning.
 */
export function recordInsight(
  agentRole: string,
  runId: string,
  summary: string,
  context: string,
  lesson: string,
  tags: string[] = []
): JournalEntry {
  return addJournalEntry({
    agentRole,
    runId,
    type: "insight",
    summary,
    context,
    lesson,
    tags: ["insight", ...tags],
  });
}

/**
 * Get recent journal entries for an agent.
 */
export function getRecentEntries(
  agentRole: string,
  limit = 10
): JournalEntry[] {
  return getJournalEntriesByAgent(agentRole, { limit });
}

/**
 * Get entries by type.
 */
export function getEntriesByType(
  agentRole: string,
  type: "success" | "failure" | "insight",
  limit = 10
): JournalEntry[] {
  return getJournalEntriesByAgent(agentRole, { limit, type });
}

/**
 * Format journal entries for injection into agent context.
 */
export function formatEntriesForContext(entries: JournalEntry[]): string {
  if (entries.length === 0) {
    return "";
  }

  const lines = ["## Recent Learnings\n"];

  for (const entry of entries) {
    const icon =
      entry.type === "success"
        ? "[OK]"
        : entry.type === "failure"
          ? "[FAIL]"
          : "[INFO]";

    lines.push(`${icon} **${entry.summary}**`);

    if (entry.lesson) {
      lines.push(`   Lesson: ${entry.lesson}`);
    }

    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Get formatted journal context for an agent.
 * This is injected into the agent's system prompt.
 */
export function getJournalContext(agentRole: string): string {
  // Get a mix of recent entries and failures
  const recentEntries = getRecentEntries(agentRole, 5);
  const recentFailures = getEntriesByType(agentRole, "failure", 3);

  // Combine and deduplicate
  const entryIds = new Set(recentEntries.map((e) => e.id));
  const combinedEntries = [...recentEntries];

  for (const failure of recentFailures) {
    if (!entryIds.has(failure.id)) {
      combinedEntries.push(failure);
    }
  }

  // Sort by timestamp descending
  combinedEntries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return formatEntriesForContext(combinedEntries.slice(0, 8));
}

