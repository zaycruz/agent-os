import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildApp } from "../src/server.js";
import { initTestDatabase, closeDatabase } from "../src/store/db.js";
import type { FastifyInstance } from "fastify";

describe("API", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    initTestDatabase();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  describe("Health Check", () => {
    it("should return ok status", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/health",
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.status).toBe("ok");
      expect(body.timestamp).toBeDefined();
    });
  });

  describe("Workspaces", () => {
    it("should create a workspace", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.body);
      expect(body.id).toBeDefined();
      expect(body.name).toBe("test-repo");
      expect(body.absolutePath).toBe("/path/to/repo");
    });

    it("should list workspaces", async () => {
      // Create a workspace first
      await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });

      const response = await app.inject({
        method: "GET",
        url: "/workspaces",
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.workspaces).toHaveLength(1);
    });

    it("should get a workspace by id", async () => {
      const createResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });

      const created = JSON.parse(createResponse.body);

      const response = await app.inject({
        method: "GET",
        url: `/workspaces/${created.id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.id).toBe(created.id);
    });

    it("should return 404 for non-existent workspace", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/workspaces/non-existent",
      });

      expect(response.statusCode).toBe(404);
    });

    it("should delete a workspace", async () => {
      const createResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });

      const created = JSON.parse(createResponse.body);

      const deleteResponse = await app.inject({
        method: "DELETE",
        url: `/workspaces/${created.id}`,
      });

      expect(deleteResponse.statusCode).toBe(204);

      const getResponse = await app.inject({
        method: "GET",
        url: `/workspaces/${created.id}`,
      });

      expect(getResponse.statusCode).toBe(404);
    });

    it("should validate workspace creation", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "", // Invalid: empty
          absolutePath: "/path/to/repo",
        },
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe("Runs", () => {
    it("should create a run", async () => {
      // Create workspace first
      const wsResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      const response = await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Build a feature",
          workspaceIds: [workspace.id],
          agentRoles: [{ name: "server_agent", workspaceId: workspace.id }],
        },
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.body);
      expect(body.id).toBeDefined();
      expect(body.goal).toBe("Build a feature");
      expect(body.status).toBe("pending");
    });

    it("should list runs", async () => {
      const wsResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Goal 1",
          workspaceIds: [workspace.id],
          agentRoles: [{ name: "agent", workspaceId: workspace.id }],
        },
      });

      const response = await app.inject({
        method: "GET",
        url: "/runs",
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.runs.length).toBeGreaterThanOrEqual(1);
    });

    it("should get a run by id", async () => {
      const wsResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      const createResponse = await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Test goal",
          workspaceIds: [workspace.id],
          agentRoles: [{ name: "agent", workspaceId: workspace.id }],
        },
      });
      const created = JSON.parse(createResponse.body);

      const response = await app.inject({
        method: "GET",
        url: `/runs/${created.id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.id).toBe(created.id);
    });

    it("should validate workspace existence on run creation", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Test goal",
          workspaceIds: ["non-existent"],
          agentRoles: [{ name: "agent", workspaceId: "non-existent" }],
        },
      });

      expect(response.statusCode).toBe(400);
      const body = JSON.parse(response.body);
      expect(body.error).toContain("Workspace not found");
    });

    it("should get todos for a run", async () => {
      const wsResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      const runResponse = await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Test goal",
          workspaceIds: [workspace.id],
          agentRoles: [{ name: "agent", workspaceId: workspace.id }],
        },
      });
      const run = JSON.parse(runResponse.body);

      const response = await app.inject({
        method: "GET",
        url: `/runs/${run.id}/todos`,
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.todos).toBeDefined();
      expect(Array.isArray(body.todos)).toBe(true);
    });
  });

  describe("Events", () => {
    it("should get event history for a run", async () => {
      const wsResponse = await app.inject({
        method: "POST",
        url: "/workspaces",
        payload: {
          name: "test-repo",
          absolutePath: "/path/to/repo",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      const runResponse = await app.inject({
        method: "POST",
        url: "/runs",
        payload: {
          goal: "Test goal",
          workspaceIds: [workspace.id],
          agentRoles: [{ name: "agent", workspaceId: workspace.id }],
        },
      });
      const run = JSON.parse(runResponse.body);

      // Wait a bit for events to be created
      await new Promise((resolve) => setTimeout(resolve, 100));

      const response = await app.inject({
        method: "GET",
        url: `/runs/${run.id}/events/history`,
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.events).toBeDefined();
    });
  });

  describe("Journals", () => {
    it("should get journal entries for an agent", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/agents/test-agent/journal",
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.entries).toBeDefined();
      expect(Array.isArray(body.entries)).toBe(true);
    });

    it("should support limit query parameter", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/agents/test-agent/journal?limit=5",
      });

      expect(response.statusCode).toBe(200);
    });

    it("should support type query parameter", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/agents/test-agent/journal?type=failure",
      });

      expect(response.statusCode).toBe(200);
    });
  });

  describe("Planning", () => {
    it("should return planning context with workspace IDs", async () => {
      // Create a workspace
      const wsResponse = await app.inject({
        method: "POST",
        url: "/api/workspaces",
        payload: {
          name: "test-workspace",
          absolutePath: "/path/to/workspace",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      const response = await app.inject({
        method: "GET",
        url: "/api/planning/context",
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.workspaces).toBeDefined();
      expect(body.workspaces.length).toBeGreaterThanOrEqual(1);
      
      const ws = body.workspaces.find((w: { id: string }) => w.id === workspace.id);
      expect(ws).toBeDefined();
      expect(ws.id).toBe(workspace.id);
      expect(ws.name).toBe("test-workspace");
    });

    it("should accept planning chat messages", async () => {
      // Create a workspace first
      await app.inject({
        method: "POST",
        url: "/api/workspaces",
        payload: {
          name: "test-workspace",
          absolutePath: "/path/to/workspace",
        },
      });

      const response = await app.inject({
        method: "POST",
        url: "/api/planning/chat",
        payload: {
          messages: [
            { role: "user", content: "Create a hello world page" },
          ],
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.message).toBeDefined();
    });

    it("should return plan with correct workspace UUID not name (regression test)", async () => {
      // Create a workspace with a specific name
      const wsResponse = await app.inject({
        method: "POST",
        url: "/api/workspaces",
        payload: {
          name: "my-project-repo",
          absolutePath: "/path/to/my-project",
        },
      });
      const workspace = JSON.parse(wsResponse.body);

      // Simulate mock response that would return a plan
      // The mock responds to the second message with a plan
      const response = await app.inject({
        method: "POST",
        url: "/api/planning/chat",
        payload: {
          messages: [
            { role: "user", content: "Create a feature" },
            { role: "assistant", content: "I can help with that." },
            { role: "user", content: "Use my-project-repo" },
          ],
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      
      // If a plan is returned, verify workspace IDs are UUIDs not names
      if (body.plan) {
        for (const ws of body.plan.workspaces) {
          // The ID should be a UUID (workspace.id), not the name
          expect(ws.id).not.toBe("my-project-repo");
          expect(ws.id).toBe(workspace.id);
        }
      }
    });
  });
});

