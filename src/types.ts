import { z } from "zod";

// ─────────────────────────────────────────────────────────────────────────────
// Workspace
// ─────────────────────────────────────────────────────────────────────────────

export const WorkspaceSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  absolutePath: z.string().min(1),
  createdAt: z.string().datetime(),
});

export type Workspace = z.infer<typeof WorkspaceSchema>;

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1),
  absolutePath: z.string().min(1),
});

export type CreateWorkspace = z.infer<typeof CreateWorkspaceSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Run
// ─────────────────────────────────────────────────────────────────────────────

export const RunStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

export type RunStatus = z.infer<typeof RunStatusSchema>;

export const AgentRoleSchema = z.object({
  name: z.string().min(1),
  workspaceId: z.string(),
  description: z.string().optional(),
});

export type AgentRole = z.infer<typeof AgentRoleSchema>;

export const RunSchema = z.object({
  id: z.string(),
  goal: z.string().min(1),
  status: RunStatusSchema,
  agentRoles: z.array(AgentRoleSchema),
  summary: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
});

export type Run = z.infer<typeof RunSchema>;

export const CreateRunSchema = z.object({
  goal: z.string().min(1),
  workspaceIds: z.array(z.string()).min(1),
  agentRoles: z.array(AgentRoleSchema).min(1),
});

export type CreateRun = z.infer<typeof CreateRunSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Events
// ─────────────────────────────────────────────────────────────────────────────

export const EventTypeSchema = z.enum([
  "run_started",
  "run_completed",
  "run_failed",
  "run_cancelled",
  "agent_message",
  "tool_use",
  "tool_result",
  "handoff",
  "error",
  "review_phase_started",
  "review_agent",
]);

export type EventType = z.infer<typeof EventTypeSchema>;

export const RunEventSchema = z.object({
  id: z.string(),
  runId: z.string(),
  type: EventTypeSchema,
  agentRole: z.string().nullable(),
  payload: z.record(z.unknown()),
  createdAt: z.string().datetime(),
});

export type RunEvent = z.infer<typeof RunEventSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Handoff
// ─────────────────────────────────────────────────────────────────────────────

export const HandoffTypeSchema = z.enum(["request", "response", "error"]);

export type HandoffType = z.infer<typeof HandoffTypeSchema>;

export const HandoffPayloadSchema = z.object({
  task: z.string().optional(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

export type HandoffPayload = z.infer<typeof HandoffPayloadSchema>;

export const HandoffSchema = z.object({
  id: z.string(),
  runId: z.string(),
  from: z.string(),
  to: z.string(),
  type: HandoffTypeSchema,
  payload: HandoffPayloadSchema,
  createdAt: z.string().datetime(),
  processedAt: z.string().datetime().nullable(),
});

export type Handoff = z.infer<typeof HandoffSchema>;

export const CreateHandoffSchema = z.object({
  from: z.string(),
  to: z.string(),
  type: HandoffTypeSchema,
  payload: HandoffPayloadSchema,
});

export type CreateHandoff = z.infer<typeof CreateHandoffSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Journal
// ─────────────────────────────────────────────────────────────────────────────

export const JournalEntryTypeSchema = z.enum(["success", "failure", "insight"]);

export type JournalEntryType = z.infer<typeof JournalEntryTypeSchema>;

export const JournalEntrySchema = z.object({
  id: z.string(),
  agentRole: z.string(),
  runId: z.string(),
  timestamp: z.string().datetime(),
  type: JournalEntryTypeSchema,
  summary: z.string(),
  context: z.string(),
  lesson: z.string(),
  tags: z.array(z.string()),
});

export type JournalEntry = z.infer<typeof JournalEntrySchema>;

export const CreateJournalEntrySchema = z.object({
  agentRole: z.string(),
  runId: z.string(),
  type: JournalEntryTypeSchema,
  summary: z.string(),
  context: z.string(),
  lesson: z.string(),
  tags: z.array(z.string()).default([]),
});

export type CreateJournalEntry = z.infer<typeof CreateJournalEntrySchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Agent Todo
// ─────────────────────────────────────────────────────────────────────────────

export const AgentTodoStatusSchema = z.enum([
  "pending",
  "in_progress",
  "completed",
  "blocked",
]);

export type AgentTodoStatus = z.infer<typeof AgentTodoStatusSchema>;

export const AgentTodoSchema = z.object({
  id: z.string(),
  agentRole: z.string(),
  runId: z.string(),
  content: z.string(),
  status: AgentTodoStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  blockedBy: z.string().nullable(),
  notes: z.string().nullable(),
});

export type AgentTodo = z.infer<typeof AgentTodoSchema>;

export const CreateAgentTodoSchema = z.object({
  agentRole: z.string(),
  runId: z.string(),
  content: z.string(),
  status: AgentTodoStatusSchema.default("pending"),
  blockedBy: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});

export type CreateAgentTodo = z.infer<typeof CreateAgentTodoSchema>;

export const UpdateAgentTodoSchema = z.object({
  status: AgentTodoStatusSchema.optional(),
  blockedBy: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export type UpdateAgentTodo = z.infer<typeof UpdateAgentTodoSchema>;

