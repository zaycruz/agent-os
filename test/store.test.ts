import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  initTestDatabase,
  closeDatabase,
} from "../src/store/db.js";
import {
  createWorkspace,
  getAllWorkspaces,
  getWorkspaceById,
  deleteWorkspace,
  createRun,
  getRunById,
  getAllRuns,
  updateRunStatus,
  createEvent,
  getEventsByRunId,
  createHandoff,
  getHandoffsByRunId,
  getPendingHandoffsForAgent,
  markHandoffProcessed,
  createJournalEntry,
  getJournalEntriesByAgent,
  createAgentTodo,
  getTodosByRunId,
  getTodosByAgentRole,
  updateAgentTodo,
  savePullRequest,
  getPullRequestsByRunId,
  updatePullRequestStatus,
} from "../src/store/repos.js";

describe("Store", () => {
  beforeEach(() => {
    initTestDatabase();
  });

  afterEach(() => {
    closeDatabase();
  });

  describe("Workspaces", () => {
    it("should create and retrieve a workspace", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      expect(ws.id).toBeDefined();
      expect(ws.name).toBe("test-repo");
      expect(ws.absolutePath).toBe("/path/to/repo");
      expect(ws.createdAt).toBeDefined();

      const retrieved = getWorkspaceById(ws.id);
      expect(retrieved).toEqual(ws);
    });

    it("should list all workspaces", () => {
      createWorkspace({ name: "repo1", absolutePath: "/path/to/repo1" });
      createWorkspace({ name: "repo2", absolutePath: "/path/to/repo2" });

      const workspaces = getAllWorkspaces();
      expect(workspaces).toHaveLength(2);
    });

    it("should delete a workspace", () => {
      const ws = createWorkspace({
        name: "to-delete",
        absolutePath: "/path/to/delete",
      });

      const deleted = deleteWorkspace(ws.id);
      expect(deleted).toBe(true);

      const retrieved = getWorkspaceById(ws.id);
      expect(retrieved).toBeNull();
    });

    it("should return false when deleting non-existent workspace", () => {
      const deleted = deleteWorkspace("non-existent");
      expect(deleted).toBe(false);
    });
  });

  describe("Runs", () => {
    it("should create and retrieve a run", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Build a feature",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "server_agent", workspaceId: ws.id }],
      });

      expect(run.id).toBeDefined();
      expect(run.goal).toBe("Build a feature");
      expect(run.status).toBe("pending");
      expect(run.agentRoles).toHaveLength(1);

      const retrieved = getRunById(run.id);
      expect(retrieved).toEqual(run);
    });

    it("should list all runs", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      createRun({
        goal: "Goal 1",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent1", workspaceId: ws.id }],
      });

      createRun({
        goal: "Goal 2",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent2", workspaceId: ws.id }],
      });

      const runs = getAllRuns();
      expect(runs).toHaveLength(2);
    });

    it("should update run status", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      updateRunStatus(run.id, "running");
      let updated = getRunById(run.id);
      expect(updated?.status).toBe("running");

      updateRunStatus(run.id, "completed", "Task completed successfully");
      updated = getRunById(run.id);
      expect(updated?.status).toBe("completed");
      expect(updated?.summary).toBe("Task completed successfully");
      expect(updated?.completedAt).toBeDefined();
    });
  });

  describe("Events", () => {
    it("should create and retrieve events", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      createEvent(run.id, "run_started", { goal: run.goal });
      createEvent(run.id, "agent_message", { content: "Hello" }, "agent");
      createEvent(run.id, "run_completed", { summary: "Done" });

      const events = getEventsByRunId(run.id);
      expect(events).toHaveLength(3);
      expect(events[0].type).toBe("run_started");
      expect(events[1].type).toBe("agent_message");
      expect(events[1].agentRole).toBe("agent");
      expect(events[2].type).toBe("run_completed");
    });
  });

  describe("Handoffs", () => {
    it("should create and retrieve handoffs", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [
          { name: "server_agent", workspaceId: ws.id },
          { name: "client_agent", workspaceId: ws.id },
        ],
      });

      const handoff = createHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Update API client" },
      });

      expect(handoff.id).toBeDefined();
      expect(handoff.from).toBe("server_agent");
      expect(handoff.to).toBe("client_agent");
      expect(handoff.processedAt).toBeNull();

      const handoffs = getHandoffsByRunId(run.id);
      expect(handoffs).toHaveLength(1);
    });

    it("should get pending handoffs for an agent", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [
          { name: "server_agent", workspaceId: ws.id },
          { name: "client_agent", workspaceId: ws.id },
        ],
      });

      createHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Update models" },
      });

      createHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Update endpoints" },
      });

      const pending = getPendingHandoffsForAgent(run.id, "client_agent");
      expect(pending).toHaveLength(2);

      // Mark one as processed
      markHandoffProcessed(pending[0].id);

      const stillPending = getPendingHandoffsForAgent(run.id, "client_agent");
      expect(stillPending).toHaveLength(1);
    });
  });

  describe("Journal", () => {
    it("should create and retrieve journal entries", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      createJournalEntry({
        agentRole: "agent",
        runId: run.id,
        type: "success",
        summary: "Completed task",
        context: "src/app.ts",
        lesson: "Use async/await",
        tags: ["typescript", "async"],
      });

      createJournalEntry({
        agentRole: "agent",
        runId: run.id,
        type: "failure",
        summary: "Test failed",
        context: "test/app.test.ts",
        lesson: "Check mocks",
        tags: ["testing"],
      });

      const entries = getJournalEntriesByAgent("agent");
      expect(entries).toHaveLength(2);

      const failures = getJournalEntriesByAgent("agent", { type: "failure" });
      expect(failures).toHaveLength(1);
      expect(failures[0].type).toBe("failure");
    });
  });

  describe("Agent Todos", () => {
    it("should create and retrieve todos", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      const todo = createAgentTodo({
        agentRole: "agent",
        runId: run.id,
        content: "Implement feature X",
        status: "pending",
        blockedBy: null,
        notes: null,
      });

      expect(todo.id).toBeDefined();
      expect(todo.content).toBe("Implement feature X");
      expect(todo.status).toBe("pending");

      const todos = getTodosByRunId(run.id);
      expect(todos).toHaveLength(1);
    });

    it("should update todo status", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      const todo = createAgentTodo({
        agentRole: "agent",
        runId: run.id,
        content: "Task 1",
        status: "pending",
        blockedBy: null,
        notes: null,
      });

      updateAgentTodo(todo.id, { status: "in_progress" });
      let updated = getTodosByAgentRole(run.id, "agent")[0];
      expect(updated.status).toBe("in_progress");

      updateAgentTodo(todo.id, {
        status: "completed",
        notes: "Done successfully",
      });
      updated = getTodosByAgentRole(run.id, "agent")[0];
      expect(updated.status).toBe("completed");
      expect(updated.notes).toBe("Done successfully");
    });

    it("should filter todos by agent role", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [
          { name: "agent1", workspaceId: ws.id },
          { name: "agent2", workspaceId: ws.id },
        ],
      });

      createAgentTodo({
        agentRole: "agent1",
        runId: run.id,
        content: "Task for agent1",
        status: "pending",
        blockedBy: null,
        notes: null,
      });

      createAgentTodo({
        agentRole: "agent2",
        runId: run.id,
        content: "Task for agent2",
        status: "pending",
        blockedBy: null,
        notes: null,
      });

      const agent1Todos = getTodosByAgentRole(run.id, "agent1");
      expect(agent1Todos).toHaveLength(1);
      expect(agent1Todos[0].agentRole).toBe("agent1");

      const agent2Todos = getTodosByAgentRole(run.id, "agent2");
      expect(agent2Todos).toHaveLength(1);
      expect(agent2Todos[0].agentRole).toBe("agent2");
    });
  });

  describe("Pull Requests", () => {
    it("should save and retrieve pull requests", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "backend_agent", workspaceId: ws.id }],
      });

      const pr = savePullRequest({
        runId: run.id,
        agentRole: "backend_agent",
        repoFullName: "owner/repo",
        prNumber: 42,
        branchName: "backend_agent/add-feature",
        title: "[backend_agent] Add new feature",
        status: "open",
      });

      expect(pr.id).toBeDefined();
      expect(pr.prNumber).toBe(42);
      expect(pr.status).toBe("open");

      const prs = getPullRequestsByRunId(run.id);
      expect(prs).toHaveLength(1);
      expect(prs[0].title).toBe("[backend_agent] Add new feature");
    });

    it("should update pull request status", () => {
      const ws = createWorkspace({
        name: "test-repo",
        absolutePath: "/path/to/repo",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [ws.id],
        agentRoles: [{ name: "agent", workspaceId: ws.id }],
      });

      savePullRequest({
        runId: run.id,
        agentRole: "agent",
        repoFullName: "owner/repo",
        prNumber: 123,
        branchName: "agent/fix-bug",
        title: "[agent] Fix bug",
        status: "open",
      });

      // Update to merged
      const updated = updatePullRequestStatus(run.id, 123, "merged");
      expect(updated).toBe(true);

      const prs = getPullRequestsByRunId(run.id);
      expect(prs[0].status).toBe("merged");
      expect(prs[0].mergedAt).not.toBeNull();
    });
  });
});

