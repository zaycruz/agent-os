import {
  createAgentTodo,
  getTodosByRunId,
  getTodosByAgentRole,
  updateAgentTodo,
} from "../store/repos.js";
import type { AgentTodo, CreateAgentTodo } from "../types.js";

/**
 * Create a new todo item for an agent.
 */
export function addTodo(data: CreateAgentTodo): AgentTodo {
  return createAgentTodo(data);
}

/**
 * Create multiple todos at once (e.g., task decomposition).
 */
export function addTodos(
  agentRole: string,
  runId: string,
  items: string[]
): AgentTodo[] {
  return items.map((content) =>
    createAgentTodo({
      agentRole,
      runId,
      content,
      status: "pending",
      blockedBy: null,
      notes: null,
    })
  );
}

/**
 * Get all todos for a run.
 */
export function getRunTodos(runId: string): AgentTodo[] {
  return getTodosByRunId(runId);
}

/**
 * Get todos for a specific agent in a run.
 */
export function getAgentTodos(runId: string, agentRole: string): AgentTodo[] {
  return getTodosByAgentRole(runId, agentRole);
}

/**
 * Update a todo's status.
 */
export function updateTodoStatus(
  id: string,
  status: "pending" | "in_progress" | "completed" | "blocked"
): AgentTodo | null {
  return updateAgentTodo(id, { status });
}

/**
 * Mark a todo as in progress.
 */
export function startTodo(id: string): AgentTodo | null {
  return updateAgentTodo(id, { status: "in_progress" });
}

/**
 * Mark a todo as completed.
 */
export function completeTodo(id: string, notes?: string): AgentTodo | null {
  return updateAgentTodo(id, { status: "completed", notes });
}

/**
 * Mark a todo as blocked.
 */
export function blockTodo(
  id: string,
  blockedBy: string,
  notes?: string
): AgentTodo | null {
  return updateAgentTodo(id, { status: "blocked", blockedBy, notes });
}

/**
 * Update todo with notes.
 */
export function updateTodoNotes(id: string, notes: string): AgentTodo | null {
  return updateAgentTodo(id, { notes });
}

/**
 * Get progress summary for an agent.
 */
export function getProgressSummary(runId: string, agentRole: string) {
  const todos = getAgentTodos(runId, agentRole);

  const counts = {
    total: todos.length,
    pending: 0,
    in_progress: 0,
    completed: 0,
    blocked: 0,
  };

  for (const todo of todos) {
    counts[todo.status]++;
  }

  const percentComplete =
    counts.total > 0 ? Math.round((counts.completed / counts.total) * 100) : 0;

  return {
    ...counts,
    percentComplete,
  };
}

/**
 * Format todos for display or context injection.
 */
export function formatTodosForContext(todos: AgentTodo[]): string {
  if (todos.length === 0) {
    return "";
  }

  const lines = ["## Current Tasks\n"];

  const statusIcons: Record<string, string> = {
    pending: "[ ]",
    in_progress: "[>]",
    completed: "[x]",
    blocked: "[!]",
  };

  for (const todo of todos) {
    const icon = statusIcons[todo.status] || "[ ]";
    lines.push(`${icon} ${todo.content}`);

    if (todo.notes) {
      lines.push(`    Note: ${todo.notes}`);
    }

    if (todo.blockedBy) {
      lines.push(`    Blocked by: ${todo.blockedBy}`);
    }
  }

  return lines.join("\n");
}

