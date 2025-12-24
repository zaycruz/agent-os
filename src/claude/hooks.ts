import { resolve, relative, isAbsolute } from "path";
import { createEvent, createJournalEntry } from "../store/repos.js";
import { eventEmitter } from "../orchestrator/EventBus.js";

/**
 * Hook context provided by the Claude Agent SDK.
 */
interface HookContext {
  workingDirectory?: string;
}

/**
 * Tool input for file operations.
 */
interface FileToolInput {
  tool_input?: {
    file_path?: string;
    path?: string;
    command?: string;
  };
}

/**
 * Hook result to allow, block, or modify tool execution.
 */
interface HookResult {
  decision?: "allow" | "block";
  reason?: string;
}

/**
 * Create a PreToolUse hook that enforces workspace boundaries.
 * Blocks Edit/Write operations outside the allowed workspace root.
 */
export function createPathEnforcementHook(
  runId: string,
  agentRole: string,
  allowedRoot: string
) {
  return async (
    input: FileToolInput,
    _toolUseId: string,
    context: HookContext
  ): Promise<HookResult> => {
    const toolInput = input.tool_input;
    if (!toolInput) {
      return {};
    }

    const filePath = toolInput.file_path || toolInput.path;
    if (!filePath) {
      return {};
    }

    // Resolve the absolute path
    const workDir = context.workingDirectory || allowedRoot;
    const absolutePath = isAbsolute(filePath)
      ? filePath
      : resolve(workDir, filePath);

    // Normalize paths for comparison
    const normalizedAllowed = resolve(allowedRoot);
    const normalizedTarget = resolve(absolutePath);

    // Check if path is within allowed root
    const relativePath = relative(normalizedAllowed, normalizedTarget);
    const isWithinRoot =
      !relativePath.startsWith("..") && !isAbsolute(relativePath);

    if (!isWithinRoot) {
      const reason = `Blocked: Path "${filePath}" is outside allowed workspace "${allowedRoot}"`;

      // Log the blocked operation
      const event = createEvent(
        runId,
        "error",
        {
          type: "path_enforcement",
          blockedPath: filePath,
          allowedRoot,
          agentRole,
        },
        agentRole
      );
      eventEmitter.emit("event", event);

      return {
        decision: "block",
        reason,
      };
    }

    return {};
  };
}

/**
 * Create a PostToolUse hook that logs all file modifications.
 */
export function createAuditLogHook(runId: string, agentRole: string) {
  return async (
    input: FileToolInput,
    toolUseId: string,
    _context: HookContext
  ): Promise<HookResult> => {
    const toolInput = input.tool_input;
    if (!toolInput) {
      return {};
    }

    const filePath = toolInput.file_path || toolInput.path;
    const command = toolInput.command;

    // Log the tool use
    const event = createEvent(
      runId,
      "tool_use",
      {
        toolUseId,
        filePath,
        command,
        agentRole,
      },
      agentRole
    );
    eventEmitter.emit("event", event);

    return {};
  };
}

/**
 * Create a hook that verifies git branch before allowing writes.
 */
export function createBranchEnforcementHook(
  _runId: string,
  _agentRole: string,
  _workspacePath: string
) {
  return async (
    input: FileToolInput,
    _toolUseId: string,
    _context: HookContext
  ): Promise<HookResult> => {
    const toolInput = input.tool_input;
    if (!toolInput) {
      return {};
    }

    // Only check for write operations - this is checked by the tool matcher
    // The actual branch check would require running git commands
    // For v1, we rely on the agent following instructions + post-task compliance checks

    return {};
  };
}

/**
 * Create a Stop hook that records task completion in the journal.
 */
export function createCompletionJournalHook(
  journalRunId: string,
  journalAgentRole: string
) {
  return async (
    result: { result?: string; error?: string },
    _context: HookContext
  ): Promise<void> => {
    if (result.error) {
      createJournalEntry({
        agentRole: journalAgentRole,
        runId: journalRunId,
        type: "failure",
        summary: "Task failed with error",
        context: result.error.substring(0, 500),
        lesson: "Review error and adjust approach",
        tags: ["error", "task-failure"],
      });
    } else if (result.result) {
      createJournalEntry({
        agentRole: journalAgentRole,
        runId: journalRunId,
        type: "success",
        summary: "Task completed successfully",
        context: result.result.substring(0, 500),
        lesson: "",
        tags: ["success", "task-complete"],
      });
    }
  };
}

/**
 * Build hooks configuration for an agent.
 */
export function buildAgentHooks(
  runId: string,
  agentRole: string,
  workspacePath: string
) {
  return {
    PreToolUse: [
      {
        matcher: "Edit|Write",
        hooks: [createPathEnforcementHook(runId, agentRole, workspacePath)],
      },
      {
        matcher: "Edit|Write",
        hooks: [createBranchEnforcementHook(runId, agentRole, workspacePath)],
      },
    ],
    PostToolUse: [
      {
        matcher: "Edit|Write|Bash",
        hooks: [createAuditLogHook(runId, agentRole)],
      },
    ],
    Stop: [createCompletionJournalHook(runId, agentRole)],
  };
}

