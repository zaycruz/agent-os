import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  initTestDatabase,
  closeDatabase,
} from "../src/store/db.js";
import { createWorkspace, createRun } from "../src/store/repos.js";
import { createPathEnforcementHook } from "../src/claude/hooks.js";

describe("Hooks", () => {
  let runId: string;
  const agentRole = "test-agent";
  const allowedRoot = "/home/user/project";

  beforeEach(() => {
    initTestDatabase();
    // Create workspace and run for foreign key constraints
    const ws = createWorkspace({
      name: "test-repo",
      absolutePath: allowedRoot,
    });
    const run = createRun({
      goal: "Test goal",
      workspaceIds: [ws.id],
      agentRoles: [{ name: agentRole, workspaceId: ws.id }],
    });
    runId = run.id;
  });

  afterEach(() => {
    closeDatabase();
  });

  describe("Path Enforcement Hook", () => {

    it("should allow paths within the workspace", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { file_path: "src/app.ts" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBeUndefined();
    });

    it("should allow absolute paths within the workspace", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { file_path: "/home/user/project/src/app.ts" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBeUndefined();
    });

    it("should block paths outside the workspace", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { file_path: "/etc/passwd" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBe("block");
      expect(result.reason).toContain("outside allowed workspace");
    });

    it("should block relative paths that escape the workspace", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { file_path: "../../../etc/passwd" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBe("block");
      expect(result.reason).toContain("outside allowed workspace");
    });

    it("should handle nested paths correctly", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { file_path: "src/components/Button.tsx" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBeUndefined();
    });

    it("should pass through when no file_path in input", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const result = await hook(
        { tool_input: { command: "ls -la" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );

      expect(result.decision).toBeUndefined();
    });

    it("should handle 'path' property as alternative to 'file_path'", async () => {
      const hook = createPathEnforcementHook(runId, agentRole, allowedRoot);

      const validResult = await hook(
        { tool_input: { path: "src/index.ts" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );
      expect(validResult.decision).toBeUndefined();

      const invalidResult = await hook(
        { tool_input: { path: "/other/project/file.ts" } },
        "tool-1",
        { workingDirectory: allowedRoot }
      );
      expect(invalidResult.decision).toBe("block");
    });
  });
});

