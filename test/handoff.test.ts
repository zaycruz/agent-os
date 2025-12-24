import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  initTestDatabase,
  closeDatabase,
} from "../src/store/db.js";
import {
  createWorkspace,
  createRun,
} from "../src/store/repos.js";
import {
  emitHandoff,
  consumeHandoffs,
  formatHandoffsForContext,
} from "../src/orchestrator/Handoff.js";

describe("Handoff", () => {
  beforeEach(() => {
    initTestDatabase();
  });

  afterEach(() => {
    closeDatabase();
  });

  describe("emitHandoff", () => {
    it("should create a handoff and return it", () => {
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

      const handoff = emitHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Update API models" },
      });

      expect(handoff.id).toBeDefined();
      expect(handoff.from).toBe("server_agent");
      expect(handoff.to).toBe("client_agent");
      expect(handoff.type).toBe("request");
      expect(handoff.payload.task).toBe("Update API models");
    });

    it("should throw on invalid handoff", () => {
      expect(() => {
        emitHandoff("run-id", {
          from: "", // Invalid: empty
          to: "client_agent",
          type: "request",
          payload: {},
        });
      }).toThrow();
    });
  });

  describe("consumeHandoffs", () => {
    it("should return pending handoffs and mark them processed", () => {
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

      emitHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Task 1" },
      });

      emitHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "Task 2" },
      });

      // First consumption should return both
      const firstConsume = consumeHandoffs(run.id, "client_agent");
      expect(firstConsume).toHaveLength(2);

      // Second consumption should return empty (already processed)
      const secondConsume = consumeHandoffs(run.id, "client_agent");
      expect(secondConsume).toHaveLength(0);
    });

    it("should only return handoffs for the specified agent", () => {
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
          { name: "other_agent", workspaceId: ws.id },
        ],
      });

      emitHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: { task: "For client" },
      });

      emitHandoff(run.id, {
        from: "server_agent",
        to: "other_agent",
        type: "request",
        payload: { task: "For other" },
      });

      const clientHandoffs = consumeHandoffs(run.id, "client_agent");
      expect(clientHandoffs).toHaveLength(1);
      expect(clientHandoffs[0].payload.task).toBe("For client");

      const otherHandoffs = consumeHandoffs(run.id, "other_agent");
      expect(otherHandoffs).toHaveLength(1);
      expect(otherHandoffs[0].payload.task).toBe("For other");
    });
  });

  describe("formatHandoffsForContext", () => {
    it("should return empty string for empty handoffs", () => {
      const result = formatHandoffsForContext([]);
      expect(result).toBe("");
    });

    it("should format handoffs for agent context", () => {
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

      const handoff = emitHandoff(run.id, {
        from: "server_agent",
        to: "client_agent",
        type: "request",
        payload: {
          task: "Update API client to use new response format",
        },
      });

      const formatted = formatHandoffsForContext([handoff]);

      expect(formatted).toContain("Pending Messages from Other Agents");
      expect(formatted).toContain("server_agent");
      expect(formatted).toContain("request");
      expect(formatted).toContain("Update API client");
    });

    it("should include error messages in formatted output", () => {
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

      const handoff = emitHandoff(run.id, {
        from: "client_agent",
        to: "server_agent",
        type: "error",
        payload: {
          error: "Failed to update models: type mismatch",
        },
      });

      const formatted = formatHandoffsForContext([handoff]);

      expect(formatted).toContain("Error:");
      expect(formatted).toContain("type mismatch");
    });
  });
});

