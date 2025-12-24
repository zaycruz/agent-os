import { nanoid } from "nanoid";
import { getDatabase } from "./db.js";
import type {
  Workspace,
  CreateWorkspace,
  Run,
  CreateRun,
  RunStatus,
  RunEvent,
  EventType,
  Handoff,
  CreateHandoff,
  JournalEntry,
  CreateJournalEntry,
  AgentTodo,
  CreateAgentTodo,
  UpdateAgentTodo,
  AgentRole,
} from "../types.js";

// ─────────────────────────────────────────────────────────────────────────────
// Workspaces
// ─────────────────────────────────────────────────────────────────────────────

export function createWorkspace(data: CreateWorkspace): Workspace {
  const db = getDatabase();
  const id = nanoid();
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO workspaces (id, name, absolute_path, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(id, data.name, data.absolutePath, createdAt);

  return {
    id,
    name: data.name,
    absolutePath: data.absolutePath,
    createdAt,
  };
}

export function getAllWorkspaces(): Workspace[] {
  const db = getDatabase();
  const rows = db.prepare("SELECT * FROM workspaces ORDER BY created_at DESC").all() as {
    id: string;
    name: string;
    absolute_path: string;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    absolutePath: row.absolute_path,
    createdAt: row.created_at,
  }));
}

export function getWorkspaceById(id: string): Workspace | null {
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(id) as {
    id: string;
    name: string;
    absolute_path: string;
    created_at: string;
  } | undefined;

  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    absolutePath: row.absolute_path,
    createdAt: row.created_at,
  };
}

export function deleteWorkspace(id: string): boolean {
  const db = getDatabase();
  const result = db.prepare("DELETE FROM workspaces WHERE id = ?").run(id);
  return result.changes > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Runs
// ─────────────────────────────────────────────────────────────────────────────

export function createRun(data: CreateRun): Run {
  const db = getDatabase();
  const id = nanoid();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO runs (id, goal, status, agent_roles, created_at, updated_at)
     VALUES (?, ?, 'pending', ?, ?, ?)`
  ).run(id, data.goal, JSON.stringify(data.agentRoles), now, now);

  return {
    id,
    goal: data.goal,
    status: "pending",
    agentRoles: data.agentRoles,
    summary: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export function getAllRuns(): Run[] {
  const db = getDatabase();
  const rows = db.prepare("SELECT * FROM runs ORDER BY created_at DESC").all() as {
    id: string;
    goal: string;
    status: string;
    agent_roles: string;
    summary: string | null;
    created_at: string;
    updated_at: string;
    completed_at: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    goal: row.goal,
    status: row.status as RunStatus,
    agentRoles: JSON.parse(row.agent_roles) as AgentRole[],
    summary: row.summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  }));
}

export function getRunById(id: string): Run | null {
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as {
    id: string;
    goal: string;
    status: string;
    agent_roles: string;
    summary: string | null;
    created_at: string;
    updated_at: string;
    completed_at: string | null;
  } | undefined;

  if (!row) return null;

  return {
    id: row.id,
    goal: row.goal,
    status: row.status as RunStatus,
    agentRoles: JSON.parse(row.agent_roles) as AgentRole[],
    summary: row.summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function updateRunStatus(
  id: string,
  status: RunStatus,
  summary?: string
): boolean {
  const db = getDatabase();
  const now = new Date().toISOString();
  const completedAt =
    status === "completed" || status === "failed" || status === "cancelled"
      ? now
      : null;

  const result = db
    .prepare(
      `UPDATE runs 
       SET status = ?, summary = COALESCE(?, summary), updated_at = ?, completed_at = COALESCE(?, completed_at)
       WHERE id = ?`
    )
    .run(status, summary ?? null, now, completedAt, id);

  return result.changes > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Run Events
// ─────────────────────────────────────────────────────────────────────────────

export function createEvent(
  runId: string,
  type: EventType,
  payload: Record<string, unknown>,
  agentRole?: string
): RunEvent {
  const db = getDatabase();
  const id = nanoid();
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO run_events (id, run_id, type, agent_role, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, runId, type, agentRole ?? null, JSON.stringify(payload), createdAt);

  return {
    id,
    runId,
    type,
    agentRole: agentRole ?? null,
    payload,
    createdAt,
  };
}

export function getEventsByRunId(runId: string): RunEvent[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT * FROM run_events WHERE run_id = ? ORDER BY created_at ASC")
    .all(runId) as {
    id: string;
    run_id: string;
    type: string;
    agent_role: string | null;
    payload: string;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    type: row.type as EventType,
    agentRole: row.agent_role,
    payload: JSON.parse(row.payload),
    createdAt: row.created_at,
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Handoffs
// ─────────────────────────────────────────────────────────────────────────────

export function createHandoff(runId: string, data: CreateHandoff): Handoff {
  const db = getDatabase();
  const id = nanoid();
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO handoffs (id, run_id, from_agent, to_agent, type, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, runId, data.from, data.to, data.type, JSON.stringify(data.payload), createdAt);

  return {
    id,
    runId,
    from: data.from,
    to: data.to,
    type: data.type,
    payload: data.payload,
    createdAt,
    processedAt: null,
  };
}

export function getHandoffsByRunId(runId: string): Handoff[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT * FROM handoffs WHERE run_id = ? ORDER BY created_at ASC")
    .all(runId) as {
    id: string;
    run_id: string;
    from_agent: string;
    to_agent: string;
    type: string;
    payload: string;
    created_at: string;
    processed_at: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    from: row.from_agent,
    to: row.to_agent,
    type: row.type as "request" | "response" | "error",
    payload: JSON.parse(row.payload),
    createdAt: row.created_at,
    processedAt: row.processed_at,
  }));
}

export function getPendingHandoffsForAgent(
  runId: string,
  agentRole: string
): Handoff[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT * FROM handoffs 
       WHERE run_id = ? AND to_agent = ? AND processed_at IS NULL 
       ORDER BY created_at ASC`
    )
    .all(runId, agentRole) as {
    id: string;
    run_id: string;
    from_agent: string;
    to_agent: string;
    type: string;
    payload: string;
    created_at: string;
    processed_at: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    from: row.from_agent,
    to: row.to_agent,
    type: row.type as "request" | "response" | "error",
    payload: JSON.parse(row.payload),
    createdAt: row.created_at,
    processedAt: row.processed_at,
  }));
}

export function markHandoffProcessed(id: string): boolean {
  const db = getDatabase();
  const now = new Date().toISOString();
  const result = db
    .prepare("UPDATE handoffs SET processed_at = ? WHERE id = ?")
    .run(now, id);
  return result.changes > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Journal Entries
// ─────────────────────────────────────────────────────────────────────────────

export function createJournalEntry(data: CreateJournalEntry): JournalEntry {
  const db = getDatabase();
  const id = nanoid();
  const timestamp = new Date().toISOString();

  db.prepare(
    `INSERT INTO journal_entries (id, agent_role, run_id, timestamp, type, summary, context, lesson, tags)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    data.agentRole,
    data.runId,
    timestamp,
    data.type,
    data.summary,
    data.context,
    data.lesson,
    JSON.stringify(data.tags)
  );

  return {
    id,
    agentRole: data.agentRole,
    runId: data.runId,
    timestamp,
    type: data.type,
    summary: data.summary,
    context: data.context,
    lesson: data.lesson,
    tags: data.tags,
  };
}

export function getJournalEntriesByAgent(
  agentRole: string,
  options: { limit?: number; type?: string } = {}
): JournalEntry[] {
  const db = getDatabase();
  const limit = options.limit ?? 50;

  let query = "SELECT * FROM journal_entries WHERE agent_role = ?";
  const params: (string | number)[] = [agentRole];

  if (options.type) {
    query += " AND type = ?";
    params.push(options.type);
  }

  query += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);

  const rows = db.prepare(query).all(...params) as {
    id: string;
    agent_role: string;
    run_id: string;
    timestamp: string;
    type: string;
    summary: string;
    context: string;
    lesson: string;
    tags: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    agentRole: row.agent_role,
    runId: row.run_id,
    timestamp: row.timestamp,
    type: row.type as "success" | "failure" | "insight",
    summary: row.summary,
    context: row.context,
    lesson: row.lesson,
    tags: JSON.parse(row.tags),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent Todos
// ─────────────────────────────────────────────────────────────────────────────

export function createAgentTodo(data: CreateAgentTodo): AgentTodo {
  const db = getDatabase();
  const id = nanoid();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO agent_todos (id, agent_role, run_id, content, status, created_at, updated_at, blocked_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    data.agentRole,
    data.runId,
    data.content,
    data.status ?? "pending",
    now,
    now,
    data.blockedBy ?? null,
    data.notes ?? null
  );

  return {
    id,
    agentRole: data.agentRole,
    runId: data.runId,
    content: data.content,
    status: data.status ?? "pending",
    createdAt: now,
    updatedAt: now,
    blockedBy: data.blockedBy ?? null,
    notes: data.notes ?? null,
  };
}

export function getTodosByRunId(runId: string): AgentTodo[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT * FROM agent_todos WHERE run_id = ? ORDER BY created_at ASC")
    .all(runId) as {
    id: string;
    agent_role: string;
    run_id: string;
    content: string;
    status: string;
    created_at: string;
    updated_at: string;
    blocked_by: string | null;
    notes: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    agentRole: row.agent_role,
    runId: row.run_id,
    content: row.content,
    status: row.status as "pending" | "in_progress" | "completed" | "blocked",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    blockedBy: row.blocked_by,
    notes: row.notes,
  }));
}

export function getTodosByAgentRole(
  runId: string,
  agentRole: string
): AgentTodo[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      "SELECT * FROM agent_todos WHERE run_id = ? AND agent_role = ? ORDER BY created_at ASC"
    )
    .all(runId, agentRole) as {
    id: string;
    agent_role: string;
    run_id: string;
    content: string;
    status: string;
    created_at: string;
    updated_at: string;
    blocked_by: string | null;
    notes: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    agentRole: row.agent_role,
    runId: row.run_id,
    content: row.content,
    status: row.status as "pending" | "in_progress" | "completed" | "blocked",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    blockedBy: row.blocked_by,
    notes: row.notes,
  }));
}

export function updateAgentTodo(
  id: string,
  updates: UpdateAgentTodo
): AgentTodo | null {
  const db = getDatabase();
  const now = new Date().toISOString();

  const setClauses: string[] = ["updated_at = ?"];
  const params: (string | null)[] = [now];

  if (updates.status !== undefined) {
    setClauses.push("status = ?");
    params.push(updates.status);
  }
  if (updates.blockedBy !== undefined) {
    setClauses.push("blocked_by = ?");
    params.push(updates.blockedBy);
  }
  if (updates.notes !== undefined) {
    setClauses.push("notes = ?");
    params.push(updates.notes);
  }

  params.push(id);

  db.prepare(`UPDATE agent_todos SET ${setClauses.join(", ")} WHERE id = ?`).run(
    ...params
  );

  // Fetch and return the updated todo
  const row = db.prepare("SELECT * FROM agent_todos WHERE id = ?").get(id) as {
    id: string;
    agent_role: string;
    run_id: string;
    content: string;
    status: string;
    created_at: string;
    updated_at: string;
    blocked_by: string | null;
    notes: string | null;
  } | undefined;

  if (!row) return null;

  return {
    id: row.id,
    agentRole: row.agent_role,
    runId: row.run_id,
    content: row.content,
    status: row.status as "pending" | "in_progress" | "completed" | "blocked",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    blockedBy: row.blocked_by,
    notes: row.notes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// GitHub Token
// ─────────────────────────────────────────────────────────────────────────────

export interface GitHubTokenData {
  token: string;
  username: string;
  createdAt: string;
  updatedAt: string;
}

export function setGitHubToken(token: string, username: string): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO github_tokens (id, token, username, created_at, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       token = excluded.token,
       username = excluded.username,
       updated_at = excluded.updated_at`
  ).run(token, username, now, now);
}

export function getGitHubToken(): GitHubTokenData | null {
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM github_tokens WHERE id = 1").get() as {
    token: string;
    username: string;
    created_at: string;
    updated_at: string;
  } | undefined;

  if (!row) return null;

  return {
    token: row.token,
    username: row.username,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function deleteGitHubToken(): boolean {
  const db = getDatabase();
  const result = db.prepare("DELETE FROM github_tokens WHERE id = 1").run();
  return result.changes > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// API Keys
// ─────────────────────────────────────────────────────────────────────────────

export interface ApiKeyData {
  keyName: string;
  keyValue: string;
  createdAt: string;
  updatedAt: string;
}

export function setApiKey(keyName: string, keyValue: string): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO api_keys (key_name, key_value, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key_name) DO UPDATE SET
       key_value = excluded.key_value,
       updated_at = excluded.updated_at`
  ).run(keyName, keyValue, now, now);
}

export function getApiKey(keyName: string): string | null {
  const db = getDatabase();
  const row = db
    .prepare("SELECT key_value FROM api_keys WHERE key_name = ?")
    .get(keyName) as { key_value: string } | undefined;

  return row?.key_value ?? null;
}

export function getAllApiKeys(): { keyName: string; hasValue: boolean; updatedAt: string }[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT key_name, updated_at FROM api_keys")
    .all() as { key_name: string; updated_at: string }[];

  return rows.map((row) => ({
    keyName: row.key_name,
    hasValue: true,
    updatedAt: row.updated_at,
  }));
}

export function deleteApiKey(keyName: string): boolean {
  const db = getDatabase();
  const result = db.prepare("DELETE FROM api_keys WHERE key_name = ?").run(keyName);
  return result.changes > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pull Requests
// ─────────────────────────────────────────────────────────────────────────────

export interface PullRequestData {
  id: string;
  runId: string;
  agentRole: string;
  repoFullName: string;
  prNumber: number;
  branchName: string;
  title: string;
  status: "open" | "merged" | "closed";
  mergedAt: string | null;
  createdAt: string;
}

export interface CreatePullRequestData {
  runId: string;
  agentRole: string;
  repoFullName: string;
  prNumber: number;
  branchName: string;
  title: string;
  status?: "open" | "merged" | "closed";
}

export function savePullRequest(data: CreatePullRequestData): PullRequestData {
  const db = getDatabase();
  const id = nanoid();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO pull_requests (id, run_id, agent_role, repo_full_name, pr_number, branch_name, title, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    data.runId,
    data.agentRole,
    data.repoFullName,
    data.prNumber,
    data.branchName,
    data.title,
    data.status || "open",
    now
  );

  return {
    id,
    runId: data.runId,
    agentRole: data.agentRole,
    repoFullName: data.repoFullName,
    prNumber: data.prNumber,
    branchName: data.branchName,
    title: data.title,
    status: data.status || "open",
    mergedAt: null,
    createdAt: now,
  };
}

export function getPullRequestsByRunId(runId: string): PullRequestData[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT * FROM pull_requests WHERE run_id = ? ORDER BY created_at ASC")
    .all(runId) as {
    id: string;
    run_id: string;
    agent_role: string;
    repo_full_name: string;
    pr_number: number;
    branch_name: string;
    title: string;
    status: string;
    merged_at: string | null;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    agentRole: row.agent_role,
    repoFullName: row.repo_full_name,
    prNumber: row.pr_number,
    branchName: row.branch_name,
    title: row.title,
    status: row.status as "open" | "merged" | "closed",
    mergedAt: row.merged_at,
    createdAt: row.created_at,
  }));
}

export function updatePullRequestStatus(
  runId: string,
  prNumber: number,
  status: "open" | "merged" | "closed"
): boolean {
  const db = getDatabase();
  const mergedAt = status === "merged" ? new Date().toISOString() : null;

  const result = db
    .prepare(
      `UPDATE pull_requests 
       SET status = ?, merged_at = COALESCE(?, merged_at)
       WHERE run_id = ? AND pr_number = ?`
    )
    .run(status, mergedAt, runId, prNumber);

  return result.changes > 0;
}

export function getAllPullRequests(): PullRequestData[] {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT * FROM pull_requests ORDER BY created_at DESC")
    .all() as {
    id: string;
    run_id: string;
    agent_role: string;
    repo_full_name: string;
    pr_number: number;
    branch_name: string;
    title: string;
    status: string;
    merged_at: string | null;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    agentRole: row.agent_role,
    repoFullName: row.repo_full_name,
    prNumber: row.pr_number,
    branchName: row.branch_name,
    title: row.title,
    status: row.status as "open" | "merged" | "closed",
    mergedAt: row.merged_at,
    createdAt: row.created_at,
  }));
}

