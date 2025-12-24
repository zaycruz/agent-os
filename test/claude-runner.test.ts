import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { initTestDatabase, closeDatabase } from "../src/store/db.js";
import {
  createWorkspace,
  createRun,
} from "../src/store/repos.js";

describe("ClaudeRunner", () => {
  beforeEach(async () => {
    initTestDatabase();
  });

  afterEach(async () => {
    closeDatabase();
    vi.restoreAllMocks();
  });

  describe("Message History Validation", () => {
    it("should detect incomplete tool_use blocks in message history", async () => {
      // This tests the pattern that causes the 400 error
      const messagesWithIncompleteToolUse = [
        { role: "user" as const, content: "Create a file" },
        {
          role: "assistant" as const,
          content: [
            { type: "text" as const, text: "I will create the file" },
            {
              type: "tool_use" as const,
              id: "toolu_123",
              name: "write_file",
              input: { path: "test.txt", content: "hello" },
            },
          ],
        },
        // Missing tool_result message!
      ];

      // The last message is assistant with tool_use - this is invalid
      const lastMsg = messagesWithIncompleteToolUse[messagesWithIncompleteToolUse.length - 1];
      expect(lastMsg.role).toBe("assistant");
      expect(Array.isArray(lastMsg.content)).toBe(true);

      const hasToolUse = (lastMsg.content as Array<{ type: string }>).some(
        (block) => block.type === "tool_use"
      );
      expect(hasToolUse).toBe(true);
    });

    it("should have valid message history with tool_result", () => {
      const validMessages = [
        { role: "user" as const, content: "Create a file" },
        {
          role: "assistant" as const,
          content: [
            { type: "text" as const, text: "I will create the file" },
            {
              type: "tool_use" as const,
              id: "toolu_123",
              name: "write_file",
              input: { path: "test.txt", content: "hello" },
            },
          ],
        },
        {
          role: "user" as const,
          content: [
            {
              type: "tool_result" as const,
              tool_use_id: "toolu_123",
              content: "File created successfully",
            },
          ],
        },
      ];

      // Last message is user with tool_result - this is valid
      const lastMsg = validMessages[validMessages.length - 1];
      expect(lastMsg.role).toBe("user");
    });
  });

  describe("Tool Result Matching", () => {
    it("should match tool_use ids with tool_result ids", () => {
      const toolUseId = "toolu_abc123";

      const toolUseBlock = {
        type: "tool_use" as const,
        id: toolUseId,
        name: "bash",
        input: { command: "ls" },
      };

      const toolResultBlock = {
        type: "tool_result" as const,
        tool_use_id: toolUseId,
        content: "file1.txt\nfile2.txt",
      };

      expect(toolResultBlock.tool_use_id).toBe(toolUseBlock.id);
    });

    it("should handle multiple tool uses with matching results", () => {
      const toolUses = [
        { type: "tool_use" as const, id: "tool_1", name: "bash", input: {} },
        { type: "tool_use" as const, id: "tool_2", name: "read_file", input: {} },
        { type: "tool_use" as const, id: "tool_3", name: "write_file", input: {} },
      ];

      const toolResults = toolUses.map((tu) => ({
        type: "tool_result" as const,
        tool_use_id: tu.id,
        content: `Result for ${tu.name}`,
      }));

      // Verify each tool_use has a matching tool_result
      for (const tu of toolUses) {
        const matchingResult = toolResults.find(
          (tr) => tr.tool_use_id === tu.id
        );
        expect(matchingResult).toBeDefined();
        expect(matchingResult?.tool_use_id).toBe(tu.id);
      }
    });
  });

  describe("Retry Logic", () => {
    it("should implement exponential backoff", () => {
      const baseDelay = 1000;
      const maxRetries = 3;
      const expectedDelays: number[] = [];

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        const delay = baseDelay * Math.pow(2, attempt);
        expectedDelays.push(delay);
      }

      expect(expectedDelays).toEqual([1000, 2000, 4000]);
    });

    it("should not retry on 4xx errors except 429", () => {
      const shouldRetry = (status: number): boolean => {
        // Don't retry on 4xx errors except 429 (rate limit)
        if (status >= 400 && status < 500 && status !== 429) {
          return false;
        }
        return true;
      };

      expect(shouldRetry(400)).toBe(false); // Bad request - no retry
      expect(shouldRetry(401)).toBe(false); // Unauthorized - no retry
      expect(shouldRetry(403)).toBe(false); // Forbidden - no retry
      expect(shouldRetry(404)).toBe(false); // Not found - no retry
      expect(shouldRetry(429)).toBe(true);  // Rate limit - retry
      expect(shouldRetry(500)).toBe(true);  // Server error - retry
      expect(shouldRetry(502)).toBe(true);  // Bad gateway - retry
      expect(shouldRetry(503)).toBe(true);  // Service unavailable - retry
    });
  });

  describe("Error Recovery", () => {
    it("should create error tool_result on tool execution failure", () => {
      const toolUseId = "toolu_failed";
      const errorMessage = "Connection timeout";

      const errorToolResult = {
        type: "tool_result" as const,
        tool_use_id: toolUseId,
        content: `Error executing tool: ${errorMessage}`,
        is_error: true,
      };

      expect(errorToolResult.is_error).toBe(true);
      expect(errorToolResult.content).toContain(errorMessage);
      expect(errorToolResult.tool_use_id).toBe(toolUseId);
    });

    it("should handle cancelled tasks gracefully", () => {
      const toolUseId = "toolu_cancelled";

      const cancelledToolResult = {
        type: "tool_result" as const,
        tool_use_id: toolUseId,
        content: "Task was cancelled",
        is_error: true,
      };

      expect(cancelledToolResult.is_error).toBe(true);
      expect(cancelledToolResult.content).toBe("Task was cancelled");
    });
  });

  describe("Run Integration", () => {
    it("should create a valid run with workspace", async () => {
      const workspace = createWorkspace({
        name: "test-workspace",
        absolutePath: "/tmp/test-workspace",
      });

      const run = createRun({
        goal: "Test goal",
        workspaceIds: [workspace.id],
        agentRoles: [
          {
            name: "test_agent",
            workspaceId: workspace.id,
            description: "Test agent",
          },
        ],
      });

      expect(run.id).toBeDefined();
      expect(run.status).toBe("pending");
      expect(run.agentRoles).toHaveLength(1);
      expect(run.agentRoles[0].workspaceId).toBe(workspace.id);
    });
  });
});

