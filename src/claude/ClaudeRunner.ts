import { createEvent, getApiKey, getGitHubToken } from "../store/repos.js";
import { eventEmitter } from "../orchestrator/EventBus.js";
import { buildAgentHooks } from "./hooks.js";
import type { AgentRole, Workspace } from "../types.js";
import { getAgentRulesPrompt } from "../rules/prompts.js";
import { getJournalContext } from "../state/Journal.js";
import { createGitHubClient } from "../github/client.js";
import simpleGit from "simple-git";
import { spawn } from "child_process";
import { readFile, writeFile, mkdir, readdir } from "fs/promises";
import { dirname, resolve } from "path";
import type Anthropic from "@anthropic-ai/sdk";

/**
 * Result from a Claude Agent SDK run.
 */
export interface RunResult {
  summary: string;
  success: boolean;
  pullRequests?: PullRequestInfo[];
}

/**
 * Information about a created pull request.
 */
export interface PullRequestInfo {
  agentRole: string;
  repoFullName: string;
  branchName: string;
  prNumber: number;
  prUrl: string;
  title: string;
  status: "open" | "merged" | "closed";
}

/**
 * Message from the Claude Agent SDK stream.
 */
export interface AgentMessage {
  type: string;
  subtype?: string;
  content?: string;
  result?: string;
  tool_use_id?: string;
  parent_tool_use_id?: string;
  [key: string]: unknown;
}

interface AgentRoleWithWorkspace extends AgentRole {
  workspace: Workspace;
}

/**
 * ClaudeRunner executes the entire orchestration via Claude Agent SDK.
 * Both the orchestrator and subagents run as SDK agents.
 */
export class ClaudeRunner {
  private runId: string;
  private goal: string;
  private roles: AgentRoleWithWorkspace[];

  constructor(
    runId: string,
    goal: string,
    roles: AgentRoleWithWorkspace[]
  ) {
    this.runId = runId;
    this.goal = goal;
    this.roles = roles;
  }

  async execute(isCancelled: () => boolean): Promise<RunResult> {
    // First, check if we have an Anthropic API key configured
    const apiKey = getApiKey("ANTHROPIC_API_KEY");
    
    if (apiKey) {
      // Use direct Anthropic SDK with the configured API key
      return this.executeWithAnthropicSdk(apiKey, isCancelled);
    }

    // Fallback: Check if Claude Agent SDK (CLI-based) is available
    const cliSdkAvailable = await this.checkCliSdkAvailability();
    if (cliSdkAvailable) {
      return this.executeWithCliSdk(isCancelled);
    }

    // Final fallback: mock execution for development/testing
    return this.executeMock(isCancelled);
  }

  private async checkCliSdkAvailability(): Promise<boolean> {
    try {
      await import("@anthropic-ai/claude-agent-sdk");
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Execute using direct Anthropic SDK with the configured API key.
   * This is the preferred method when an API key is available.
   */
  private async executeWithAnthropicSdk(
    apiKey: string,
    isCancelled: () => boolean
  ): Promise<RunResult> {
    const { Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    // Build the system prompt with orchestrator context
    const systemPrompt = this.buildOrchestratorPrompt();
    
    // For simplicity, we'll run each subagent task sequentially
    // In the future, this could be parallelized
    const results: string[] = [];
    let success = true;

    this.emitMessage({
      type: "system",
      subtype: "init",
      content: "Orchestrator started with Anthropic API",
    });

    try {
      // First, ask Claude to plan the tasks
      const planResponse = await client.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 4096,
        system: systemPrompt,
        messages: [
          {
            role: "user",
            content: `Please analyze this goal and execute the necessary tasks:\n\n${this.goal}`,
          },
        ],
      });

      const planText = planResponse.content
        .filter((c) => c.type === "text")
        .map((c) => (c as { type: "text"; text: string }).text)
        .join("\n");

      this.emitMessage({
        type: "assistant",
        content: planText,
      });

      // Execute each subagent's tasks
      const pullRequests: PullRequestInfo[] = [];
      const taskSlug = this.generateTaskSlug(this.goal);

      for (const role of this.roles) {
        if (isCancelled()) break;

        // Create a feature branch for this agent's work
        let branchName: string | null = null;
        try {
          branchName = await this.createAgentBranch(role, taskSlug);
        } catch {
          // Continue without branch if creation fails
          this.emitMessage({
            type: "system",
            subtype: "warning",
            content: `Could not create branch for ${role.name}, working on current branch`,
          });
        }

        this.emitMessage({
          type: "tool_use",
          tool: "Task",
          content: `Executing task for ${role.name} in ${role.workspace.name}`,
        });

        const agentResult = await this.executeSubagentTask(
          client,
          role,
          this.goal,
          isCancelled
        );

        results.push(`${role.name}: ${agentResult.summary}`);

        this.emitMessage({
          type: "tool_result",
          tool: "Task",
          result: agentResult.summary,
          parent_tool_use_id: `task-${role.name}`,
        });

        // Create PR if we have a branch and the task succeeded
        if (branchName && agentResult.success) {
          const prInfo = await this.createPullRequest(
            role,
            branchName,
            agentResult.summary
          );
          if (prInfo) {
            pullRequests.push(prInfo);
          }
        }

        if (!agentResult.success) {
          success = false;
        }
      }

      // Get final summary
      const summaryResponse = await client.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 2048,
        system: "Summarize the results of the completed tasks.",
        messages: [
          {
            role: "user",
            content: `The following tasks were completed:\n\n${results.join("\n\n")}\n\nProvide a brief summary of what was accomplished.`,
          },
        ],
      });

      const summaryText = summaryResponse.content
        .filter((c) => c.type === "text")
        .map((c) => (c as { type: "text"; text: string }).text)
        .join("\n");

      this.emitMessage({
        type: "assistant",
        result: summaryText,
      });

      // Add PR info to summary if any were created
      let fullSummary = summaryText;
      if (pullRequests.length > 0) {
        fullSummary += `\n\n## Pull Requests Created\n`;
        for (const pr of pullRequests) {
          fullSummary += `- [${pr.title}](${pr.prUrl})\n`;
        }
      }

      return {
        summary: fullSummary,
        success,
        pullRequests,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      createEvent(this.runId, "error", { error: errorMessage });
      eventEmitter.emit(
        "event",
        createEvent(this.runId, "error", { error: errorMessage })
      );

      return {
        summary: `Run failed: ${errorMessage}`,
        success: false,
      };
    }
  }

  /**
   * Define tools available to subagents.
   */
  private getAgentTools(workspacePath: string): Array<{
    name: string;
    description: string;
    input_schema: {
      type: "object";
      properties: Record<string, unknown>;
      required: string[];
    };
  }> {
    return [
      {
        name: "bash",
        description: `Execute a bash command in the workspace directory (${workspacePath}). Use this for running tests, installing dependencies, git operations, etc. Commands are executed with the workspace as the current directory.`,
        input_schema: {
          type: "object" as const,
          properties: {
            command: {
              type: "string",
              description: "The bash command to execute",
            },
          },
          required: ["command"],
        },
      },
      {
        name: "read_file",
        description: `Read the contents of a file. Paths can be relative to the workspace (${workspacePath}) or absolute.`,
        input_schema: {
          type: "object" as const,
          properties: {
            path: {
              type: "string",
              description: "Path to the file to read",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "write_file",
        description: `Write content to a file. Creates parent directories if needed. Paths can be relative to the workspace (${workspacePath}) or absolute.`,
        input_schema: {
          type: "object" as const,
          properties: {
            path: {
              type: "string",
              description: "Path to the file to write",
            },
            content: {
              type: "string",
              description: "Content to write to the file",
            },
          },
          required: ["path", "content"],
        },
      },
      {
        name: "list_directory",
        description: `List files and directories in a path. Paths can be relative to the workspace (${workspacePath}) or absolute.`,
        input_schema: {
          type: "object" as const,
          properties: {
            path: {
              type: "string",
              description: "Path to the directory to list",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "task_complete",
        description: "Signal that the task is complete. Call this when you have finished the assigned task.",
        input_schema: {
          type: "object" as const,
          properties: {
            summary: {
              type: "string",
              description: "A summary of what was accomplished",
            },
          },
          required: ["summary"],
        },
      },
    ];
  }

  /**
   * Execute a tool and return the result.
   */
  private async executeTool(
    toolName: string,
    toolInput: Record<string, unknown>,
    workspacePath: string
  ): Promise<{ result: string; isComplete?: boolean; summary?: string }> {
    // Resolve path relative to workspace
    const resolvePath = (p: string): string => {
      if (p.startsWith("/")) return p;
      return resolve(workspacePath, p);
    };

    // Security check - ensure path is within workspace
    const isPathAllowed = (p: string): boolean => {
      const resolved = resolvePath(p);
      return resolved.startsWith(workspacePath);
    };

    try {
      switch (toolName) {
        case "bash": {
          const command = toolInput.command as string;
          this.emitMessage({
            type: "tool_use",
            tool: "bash",
            content: command,
          });

          return new Promise((resolve) => {
            const child = spawn("bash", ["-c", command], {
              cwd: workspacePath,
              env: { ...process.env, HOME: process.env.HOME },
            });

            let stdout = "";
            let stderr = "";

            child.stdout.on("data", (data) => {
              stdout += data.toString();
            });

            child.stderr.on("data", (data) => {
              stderr += data.toString();
            });

            // Set a timeout
            const timeout = setTimeout(() => {
              child.kill();
              resolve({ result: `Command timed out after 60 seconds.\nOutput so far:\n${stdout}\n${stderr}` });
            }, 60000);

            child.on("close", (code) => {
              clearTimeout(timeout);
              const output = stdout + (stderr ? `\nStderr:\n${stderr}` : "");
              if (code === 0) {
                resolve({ result: output || "Command completed successfully (no output)" });
              } else {
                resolve({ result: `Command exited with code ${code}\n${output}` });
              }
            });

            child.on("error", (err) => {
              clearTimeout(timeout);
              resolve({ result: `Failed to execute command: ${err.message}` });
            });
          });
        }

        case "read_file": {
          const path = toolInput.path as string;
          const resolvedPath = resolvePath(path);

          if (!isPathAllowed(path)) {
            return { result: `Error: Path ${path} is outside the workspace` };
          }

          this.emitMessage({
            type: "tool_use",
            tool: "read_file",
            content: path,
          });

          try {
            const content = await readFile(resolvedPath, "utf-8");
            return { result: content };
          } catch (err) {
            return { result: `Error reading file: ${err instanceof Error ? err.message : String(err)}` };
          }
        }

        case "write_file": {
          const path = toolInput.path as string;
          const content = toolInput.content as string;
          const resolvedPath = resolvePath(path);

          if (!isPathAllowed(path)) {
            return { result: `Error: Path ${path} is outside the workspace` };
          }

          this.emitMessage({
            type: "tool_use",
            tool: "write_file",
            content: `Writing ${content.length} bytes to ${path}`,
          });

          try {
            // Create parent directories if needed
            await mkdir(dirname(resolvedPath), { recursive: true });
            await writeFile(resolvedPath, content, "utf-8");
            return { result: `Successfully wrote ${content.length} bytes to ${path}` };
          } catch (err) {
            return { result: `Error writing file: ${err instanceof Error ? err.message : String(err)}` };
          }
        }

        case "list_directory": {
          const path = toolInput.path as string;
          const resolvedPath = resolvePath(path);

          if (!isPathAllowed(path)) {
            return { result: `Error: Path ${path} is outside the workspace` };
          }

          this.emitMessage({
            type: "tool_use",
            tool: "list_directory",
            content: path,
          });

          try {
            const entries = await readdir(resolvedPath, { withFileTypes: true });
            const formatted = entries.map((e) => {
              const type = e.isDirectory() ? "[DIR]" : "[FILE]";
              return `${type} ${e.name}`;
            }).join("\n");
            return { result: formatted || "(empty directory)" };
          } catch (err) {
            return { result: `Error listing directory: ${err instanceof Error ? err.message : String(err)}` };
          }
        }

        case "task_complete": {
          const summary = toolInput.summary as string;
          return { result: "Task marked as complete", isComplete: true, summary };
        }

        default:
          return { result: `Unknown tool: ${toolName}` };
      }
    } catch (error) {
      return { result: `Tool execution error: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  /**
   * Make an API call with retry logic and exponential backoff.
   */
  private async callWithRetry<T>(
    fn: () => Promise<T>,
    maxRetries: number = 3,
    baseDelayMs: number = 1000
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Don't retry on 4xx errors (except 429 rate limit)
        if (error && typeof error === "object" && "status" in error) {
          const status = (error as { status: number }).status;
          if (status >= 400 && status < 500 && status !== 429) {
            throw error;
          }
        }

        // Calculate delay with exponential backoff and jitter
        const delay = baseDelayMs * Math.pow(2, attempt) + Math.random() * 1000;

        this.emitMessage({
          type: "system",
          subtype: "retry",
          content: `API call failed (attempt ${attempt + 1}/${maxRetries}), retrying in ${Math.round(delay)}ms: ${lastError.message}`,
        });

        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    throw lastError || new Error("Max retries exceeded");
  }

  /**
   * Ensure message history is valid - check if last assistant message has tool_use
   * that needs tool_results.
   */
  private ensureValidMessageHistory(messages: Anthropic.MessageParam[]): void {
    if (messages.length < 2) return;

    const lastMessage = messages[messages.length - 1];

    // If last message is from assistant with tool_use blocks, we need tool_results
    if (lastMessage.role === "assistant" && Array.isArray(lastMessage.content)) {
      const toolUseBlocks = lastMessage.content.filter(
        (block): block is Anthropic.ToolUseBlock =>
          typeof block === "object" && block !== null && "type" in block && block.type === "tool_use"
      );

      if (toolUseBlocks.length > 0) {
        // Check if we already have tool results pending
        const secondLastMessage = messages.length > 2 ? messages[messages.length - 2] : null;
        if (secondLastMessage?.role === "user" && Array.isArray(secondLastMessage.content)) {
          // Already have a user message with potential tool results
          return;
        }

        // Add placeholder tool results for any missing ones
        const toolResults: Anthropic.ToolResultBlockParam[] = toolUseBlocks.map((block) => ({
          type: "tool_result" as const,
          tool_use_id: block.id,
          content: "Tool execution was interrupted. Please retry the operation.",
          is_error: true,
        }));

        messages.push({
          role: "user",
          content: toolResults,
        });

        this.emitMessage({
          type: "system",
          subtype: "recovery",
          content: `Added ${toolResults.length} placeholder tool result(s) to maintain valid message history`,
        });
      }
    }
  }

  /**
   * Execute a single subagent's task using the Anthropic SDK with tool use.
   */
  private async executeSubagentTask(
    client: InstanceType<typeof import("@anthropic-ai/sdk").Anthropic>,
    role: AgentRoleWithWorkspace,
    goal: string,
    isCancelled: () => boolean
  ): Promise<RunResult> {
    const rulesPrompt = getAgentRulesPrompt();
    const journalContext = getJournalContext(role.name);
    const workspacePath = role.workspace.absolutePath;
    const tools = this.getAgentTools(workspacePath);

    const systemPrompt = `You are a specialized coding agent working on the "${role.workspace.name}" repository.

## Workspace
Path: ${workspacePath}

## Your Role
${role.description || `Handle tasks related to the ${role.name} role.`}

${rulesPrompt}

${journalContext}

## Available Tools
You have access to tools for executing bash commands, reading/writing files, and listing directories.
Use these tools to complete your task. All file paths should be relative to the workspace unless absolute paths are needed.

## Guidelines
1. ALWAYS start by exploring the workspace structure using list_directory and read_file to understand the codebase
2. Create a feature branch before making changes: git checkout -b ${role.name}/<task-slug>
3. Write clean, well-documented code following existing patterns
4. Write tests for any new functionality
5. Run tests to verify your changes work
6. Commit your changes with descriptive messages
7. When done, call task_complete with a summary of what you accomplished

## Important
- Only modify files within your workspace: ${workspacePath}
- Follow existing code style and conventions
- If you encounter errors, debug and fix them
- Do NOT push to main branch directly`;

    // Use proper Anthropic SDK message types
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content: `Complete this task for the ${role.workspace.name} repository:\n\n${goal}\n\n${role.description || ""}`,
      },
    ];

    let taskComplete = false;
    let taskSummary = "";
    let iterations = 0;
    const maxIterations = 50; // Prevent infinite loops
    let consecutiveErrors = 0;
    const maxConsecutiveErrors = 3;

    try {
      while (!taskComplete && iterations < maxIterations && !isCancelled()) {
        iterations++;

        this.emitMessage({
          type: "system",
          subtype: "iteration",
          content: `Agent iteration ${iterations}/${maxIterations}`,
        });

        // Ensure message history is valid before API call
        this.ensureValidMessageHistory(messages);

        let response: Anthropic.Message;
        try {
          response = await this.callWithRetry(
            () =>
              client.messages.create({
                model: "claude-sonnet-4-20250514",
                max_tokens: 4096,
                system: systemPrompt,
                tools,
                messages,
              }),
            3, // maxRetries
            1000 // baseDelayMs
          );
          consecutiveErrors = 0; // Reset on success
        } catch (apiError) {
          consecutiveErrors++;
          const errorMsg = apiError instanceof Error ? apiError.message : String(apiError);

          this.emitMessage({
            type: "error",
            content: `API error (attempt ${consecutiveErrors}/${maxConsecutiveErrors}): ${errorMsg}`,
          });

          if (consecutiveErrors >= maxConsecutiveErrors) {
            return {
              summary: `Task failed after ${maxConsecutiveErrors} consecutive API errors: ${errorMsg}`,
              success: false,
            };
          }

          // Try to recover by ensuring valid message history
          this.ensureValidMessageHistory(messages);
          continue; // Retry the iteration
        }

        // Process the response - build proper content blocks for assistant message
        const assistantContent: Anthropic.ContentBlock[] = [];
        const toolUseBlocks: Anthropic.ToolUseBlock[] = [];

        for (const block of response.content) {
          if (block.type === "text") {
            assistantContent.push(block);
            this.emitMessage({
              type: "assistant",
              content: block.text,
            });
          } else if (block.type === "tool_use") {
            assistantContent.push(block);
            toolUseBlocks.push(block);
          }
        }

        // Add assistant response to messages
        messages.push({
          role: "assistant",
          content: assistantContent,
        });

        // Check if we need to process tool calls
        if (response.stop_reason === "tool_use" && toolUseBlocks.length > 0) {
          const toolResults: Anthropic.ToolResultBlockParam[] = [];

          // Process each tool and always add a result (even on error)
          for (const block of toolUseBlocks) {
            let toolResult: Anthropic.ToolResultBlockParam;

            try {
              // Check cancellation before each tool execution
              if (isCancelled()) {
                toolResult = {
                  type: "tool_result",
                  tool_use_id: block.id,
                  content: "Task was cancelled",
                  is_error: true,
                };
              } else {
                const result = await this.executeTool(
                  block.name,
                  block.input as Record<string, unknown>,
                  workspacePath
                );

                this.emitMessage({
                  type: "tool_result",
                  tool: block.name,
                  result: result.result.substring(0, 500) + (result.result.length > 500 ? "..." : ""),
                });

                toolResult = {
                  type: "tool_result",
                  tool_use_id: block.id,
                  content: result.result,
                };

                if (result.isComplete) {
                  taskComplete = true;
                  taskSummary = result.summary || "Task completed";
                }
              }
            } catch (toolError) {
              // Always create a tool_result, even on error
              const errorMessage = toolError instanceof Error ? toolError.message : String(toolError);
              this.emitMessage({
                type: "tool_result",
                tool: block.name,
                result: `Error: ${errorMessage}`,
              });

              toolResult = {
                type: "tool_result",
                tool_use_id: block.id,
                content: `Error executing tool: ${errorMessage}`,
                is_error: true,
              };
            }

            toolResults.push(toolResult);
          }

          // ALWAYS add tool results to messages immediately after processing
          // This is CRITICAL - must happen before any potential errors
          messages.push({
            role: "user",
            content: toolResults,
          });
        } else if (response.stop_reason === "end_turn") {
          // Model finished without calling task_complete
          // Extract summary from last text block
          const lastText = response.content
            .filter((c) => c.type === "text")
            .map((c) => (c as { type: "text"; text: string }).text)
            .join("\n");

          taskComplete = true;
          taskSummary = lastText.substring(0, 500);
        }
      }

      if (isCancelled()) {
        return { summary: "Cancelled", success: false };
      }

      if (iterations >= maxIterations) {
        return {
          summary: `Task did not complete within ${maxIterations} iterations. Last state: ${taskSummary}`,
          success: false,
        };
      }

      return {
        summary: taskSummary,
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      return {
        summary: `Task failed: ${errorMessage}`,
        success: false,
      };
    }
  }

  /**
   * Execute using Claude Agent SDK (CLI-based with OAuth).
   * Fallback when no API key is configured but CLI is available.
   */
  private async executeWithCliSdk(isCancelled: () => boolean): Promise<RunResult> {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");

    // Build orchestrator prompt
    const orchestratorPrompt = this.buildOrchestratorPrompt();

    // Build subagent definitions
    const agents = this.buildSubagentDefinitions();

    // Build hooks for each subagent (path enforcement, audit logging)
    const hooksConfig = this.buildHooksConfig();

    let lastResult = "";
    let success = true;

    try {
      // Run the orchestrator agent - it will delegate to subagents via Task tool
      for await (const message of query({
        prompt: orchestratorPrompt,
        options: {
          // Orchestrator can read, search, and delegate to subagents
          allowedTools: ["Read", "Glob", "Grep", "Bash", "Task"],
          agents,
          // Hooks are applied to subagent tool use
          hooks: hooksConfig,
        },
      })) {
        if (isCancelled()) {
          break;
        }

        this.emitMessage(message as AgentMessage);

        if ("result" in message && typeof message.result === "string") {
          lastResult = message.result;
        }

        if ("error" in message) {
          success = false;
        }
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      createEvent(this.runId, "error", { error: errorMessage });
      eventEmitter.emit("event", createEvent(this.runId, "error", { error: errorMessage }));

      return {
        summary: `Run failed: ${errorMessage}`,
        success: false,
      };
    }

    return {
      summary: lastResult || "Run completed",
      success,
    };
  }

  /**
   * Build the orchestrator agent's prompt.
   */
  private buildOrchestratorPrompt(): string {
    const roleDescriptions = this.roles
      .map(
        (r) =>
          `- **${r.name}**: Works in "${r.workspace.name}" (${r.workspace.absolutePath})${r.description ? `. ${r.description}` : ""}`
      )
      .join("\n");

    return `You are an orchestrator agent coordinating a multi-repository task.

## Goal
${this.goal}

## Available Subagents
Use the Task tool to delegate work to these specialized agents:

${roleDescriptions}

## How to Delegate
Use the Task tool with the agent name to delegate tasks. Example:
- Task(agent="server_agent", task="Implement the authentication endpoint")
- Task(agent="client_agent", task="Update the login form to call the new endpoint")

## Your Responsibilities
1. Analyze the goal and break it into specific tasks for each subagent
2. Delegate tasks to the appropriate subagents using the Task tool
3. When one subagent's changes affect another repo, pass the relevant details to the affected subagent
4. Coordinate the sequence of work (e.g., backend first, then frontend)
5. Verify results and provide a final summary

## Cross-Repo Coordination
When a subagent reports changes that affect another repository:
1. Extract the relevant details (API changes, type updates, etc.)
2. Delegate a follow-up task to the affected subagent with clear instructions
3. Ensure both sides are in sync before completing

## Completion
When all tasks are complete:
1. Summarize what was accomplished in each repository
2. List any remaining items or recommendations
3. Confirm tests pass in all affected repositories

Begin by analyzing the goal and creating your task plan.`;
  }

  /**
   * Build subagent definitions for Claude Agent SDK.
   */
  private buildSubagentDefinitions(): Record<
    string,
    { description: string; prompt: string; tools: string[] }
  > {
    const agents: Record<
      string,
      { description: string; prompt: string; tools: string[] }
    > = {};

    for (const role of this.roles) {
      const rulesPrompt = getAgentRulesPrompt();
      const journalContext = getJournalContext(role.name);

      agents[role.name] = {
        description:
          role.description ||
          `Agent for "${role.workspace.name}" repository tasks.`,
        prompt: `You are a specialized agent working on the "${role.workspace.name}" repository.

## Workspace
Path: ${role.workspace.absolutePath}

## Your Role
${role.description || `Handle tasks related to the ${role.name} role.`}

${rulesPrompt}

${journalContext}

## Guidelines
1. Only modify files within your assigned workspace: ${role.workspace.absolutePath}
2. Follow the established code patterns and conventions in this repository
3. Write tests for any new functionality
4. If your changes affect other repositories, clearly report what changed and what the other repo needs to do
5. Run tests before reporting completion

## Reporting Cross-Repo Impact
When your changes require updates in other repositories:
- What changed (API endpoints, data models, interfaces, etc.)
- Why it changed
- What the other repository needs to do
- Any migration steps

Complete your task thoroughly and report back with results.`,
        tools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
      };
    }

    return agents;
  }

  /**
   * Build hooks configuration for subagents.
   */
  private buildHooksConfig() {
    // Build hooks for each subagent based on their workspace
    const hooks: Record<string, unknown> = {};

    for (const role of this.roles) {
      const agentHooks = buildAgentHooks(
        this.runId,
        role.name,
        role.workspace.absolutePath
      );
      // Merge hooks (SDK will apply based on agent context)
      Object.assign(hooks, agentHooks);
    }

    return hooks;
  }

  /**
   * Mock execution for development/testing when SDK is not available.
   */
  private async executeMock(isCancelled: () => boolean): Promise<RunResult> {
    const messages: AgentMessage[] = [
      {
        type: "system",
        subtype: "init",
        content: "Orchestrator agent started (mock mode - SDK not installed)",
      },
      {
        type: "assistant",
        content: `Analyzing goal: ${this.goal}`,
      },
    ];

    // Simulate delegating to each subagent
    for (const role of this.roles) {
      if (isCancelled()) break;

      messages.push({
        type: "tool_use",
        tool: "Task",
        content: `Delegating to ${role.name}: Work on ${role.workspace.name}`,
      });

      await new Promise((resolve) => setTimeout(resolve, 100));

      messages.push({
        type: "tool_result",
        tool: "Task",
        result: `${role.name} completed mock task in ${role.workspace.absolutePath}`,
        parent_tool_use_id: `mock-${role.name}`,
      });
    }

    messages.push({
      type: "assistant",
      result: `Mock run completed. All ${this.roles.length} subagent(s) executed mock tasks. Install @anthropic-ai/claude-agent-sdk for real execution.`,
    });

    // Emit all messages
    for (const message of messages) {
      if (isCancelled()) break;
      this.emitMessage(message);
    }

    return {
      summary: `Mock run completed. Install @anthropic-ai/claude-agent-sdk for real execution.`,
      success: true,
    };
  }

  private emitMessage(message: AgentMessage): void {
    const agentRole = message.parent_tool_use_id
      ? this.findAgentFromMessage(message)
      : "orchestrator";

    const event = createEvent(
      this.runId,
      "agent_message",
      {
        messageType: message.type,
        subtype: message.subtype,
        content: message.content,
        result: message.result,
        toolUseId: message.tool_use_id,
        parentToolUseId: message.parent_tool_use_id,
      },
      agentRole
    );

    eventEmitter.emit("event", event);
  }

  private findAgentFromMessage(message: AgentMessage): string | undefined {
    // Try to identify agent from message context
    // In real SDK usage, parent_tool_use_id tracks subagent context
    for (const role of this.roles) {
      if (
        message.parent_tool_use_id?.includes(role.name) ||
        String(message.content || "").includes(role.name)
      ) {
        return role.name;
      }
    }
    return undefined;
  }

  /**
   * Create a feature branch for an agent's work.
   */
  async createAgentBranch(
    role: AgentRoleWithWorkspace,
    taskSlug: string
  ): Promise<string> {
    const git = simpleGit(role.workspace.absolutePath);
    const branchName = `${role.name}/${taskSlug}`;

    try {
      // Make sure we're on main first
      await git.checkout("main");
      // Pull latest
      try {
        await git.pull("origin", "main");
      } catch {
        // Might fail if no remote, that's ok
      }
      // Create and checkout new branch
      await git.checkoutLocalBranch(branchName);

      this.emitMessage({
        type: "system",
        subtype: "branch_created",
        content: `Created branch: ${branchName}`,
      });

      return branchName;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.emitMessage({
        type: "system",
        subtype: "branch_error",
        content: `Failed to create branch ${branchName}: ${errorMessage}`,
      });
      throw error;
    }
  }

  /**
   * Ensure origin remote is configured for the workspace.
   * Creates GitHub repo and adds remote if necessary.
   */
  private async ensureOriginRemote(
    workspacePath: string,
    workspaceName: string,
    token: string
  ): Promise<{ owner: string; repo: string; remoteUrl: string } | null> {
    const git = simpleGit(workspacePath);
    const client = createGitHubClient(token);

    // Check existing remotes
    const remotes = await git.getRemotes(true);
    const origin = remotes.find((r) => r.name === "origin");

    if (origin?.refs?.push) {
      // Parse owner/repo from existing URL
      const match = origin.refs.push.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
      if (match) {
        return {
          owner: match[1],
          repo: match[2].replace(/\.git$/, ""),
          remoteUrl: origin.refs.push,
        };
      }
    }

    // No valid origin - need to create one
    this.emitMessage({
      type: "system",
      subtype: "remote_setup",
      content: `Setting up GitHub remote for ${workspaceName}...`,
    });

    try {
      // Check token scopes first
      const { hasRepoScope, scopes } = await client.checkTokenScopes();
      if (!hasRepoScope) {
        this.emitMessage({
          type: "system",
          subtype: "remote_error",
          content: `GitHub token missing 'repo' scope (current scopes: ${scopes.join(", ") || "none"}). ` +
            `Please update your token at Settings > GitHub to include 'repo' scope.`,
        });
        return null;
      }

      // Get authenticated user to determine owner
      const user = await client.getAuthenticatedUser();
      const owner = user.login;
      const repoName = workspaceName.replace(/[^a-zA-Z0-9-_]/g, "-");

      // Check if repo exists on GitHub
      let repoExists = false;
      try {
        await client.getRepository(owner, repoName);
        repoExists = true;
        this.emitMessage({
          type: "system",
          subtype: "remote_setup",
          content: `Found existing GitHub repository ${owner}/${repoName}`,
        });
      } catch {
        repoExists = false;
      }

      // Create repo if it doesn't exist
      if (!repoExists) {
        this.emitMessage({
          type: "system",
          subtype: "remote_setup",
          content: `Creating GitHub repository ${owner}/${repoName}...`,
        });

        await client.createRepository(repoName, {
          description: `Repository created by Agent-OS`,
          private: false,
          autoInit: false,
        });

        this.emitMessage({
          type: "system",
          subtype: "remote_setup",
          content: `Created GitHub repository ${owner}/${repoName}`,
        });
      }

      // Build remote URL with token for authentication
      const remoteUrl = `https://github.com/${owner}/${repoName}.git`;

      // Remove existing origin if broken, then add new one
      if (origin) {
        await git.removeRemote("origin");
      }
      await git.addRemote("origin", remoteUrl);

      this.emitMessage({
        type: "system",
        subtype: "remote_setup",
        content: `Configured origin remote: ${remoteUrl}`,
      });

      // Push main branch if it exists
      const branches = await git.branchLocal();
      if (branches.all.includes("main") || branches.all.includes("master")) {
        const mainBranch = branches.all.includes("main") ? "main" : "master";
        const authenticatedUrl = `https://x-access-token:${token}@github.com/${owner}/${repoName}.git`;

        try {
          await git.push(authenticatedUrl, mainBranch, ["--set-upstream"]);
          this.emitMessage({
            type: "system",
            subtype: "remote_setup",
            content: `Pushed ${mainBranch} branch to origin`,
          });
        } catch (pushError) {
          // If push fails (e.g., non-fast-forward), try force push for initial setup
          const pushErrorMsg = pushError instanceof Error ? pushError.message : String(pushError);
          if (pushErrorMsg.includes("non-fast-forward") || pushErrorMsg.includes("fetch first")) {
            await git.push(authenticatedUrl, mainBranch, ["--set-upstream", "--force"]);
            this.emitMessage({
              type: "system",
              subtype: "remote_setup",
              content: `Force pushed ${mainBranch} branch to origin (initial setup)`,
            });
          } else {
            throw pushError;
          }
        }
      }

      return { owner, repo: repoName, remoteUrl };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.emitMessage({
        type: "system",
        subtype: "remote_error",
        content: `Failed to configure origin remote: ${errorMessage}`,
      });
      return null;
    }
  }

  /**
   * Create a pull request for an agent's completed work.
   */
  async createPullRequest(
    role: AgentRoleWithWorkspace,
    branchName: string,
    taskSummary: string
  ): Promise<PullRequestInfo | null> {
    const tokenData = getGitHubToken();
    if (!tokenData) {
      this.emitMessage({
        type: "system",
        subtype: "pr_skipped",
        content: `Skipping PR creation - no GitHub token configured`,
      });
      return null;
    }

    const git = simpleGit(role.workspace.absolutePath);

    try {
      // Ensure origin remote is configured
      const remoteInfo = await this.ensureOriginRemote(
        role.workspace.absolutePath,
        role.workspace.name,
        tokenData.token
      );

      if (!remoteInfo) {
        this.emitMessage({
          type: "system",
          subtype: "pr_skipped",
          content: `Skipping PR creation - could not configure origin remote`,
        });
        return null;
      }

      const { owner, repo, remoteUrl } = remoteInfo;

      // Commit any uncommitted changes
      const status = await git.status();
      if (status.modified.length > 0 || status.not_added.length > 0) {
        await git.add(".");
        await git.commit(`${role.name}: ${taskSummary.substring(0, 50)}`);
      }

      // Push branch to remote
      const authenticatedUrl = remoteUrl.replace(
        /https:\/\//,
        `https://x-access-token:${tokenData.token}@`
      );
      await git.push(authenticatedUrl, branchName, ["--set-upstream"]);

      // Create PR via GitHub API
      const client = createGitHubClient(tokenData.token);
      const pr = await client.createPullRequest(owner, repo, {
        title: `[${role.name}] ${taskSummary.substring(0, 60)}`,
        body: `## Summary\n\n${taskSummary}\n\n## Agent\n\n- **Role**: ${role.name}\n- **Workspace**: ${role.workspace.name}\n- **Branch**: ${branchName}\n\n---\n*This PR was created automatically by Agent-OS.*`,
        head: branchName,
        base: "main",
      });

      const prInfo: PullRequestInfo = {
        agentRole: role.name,
        repoFullName: `${owner}/${repo}`,
        branchName,
        prNumber: pr.number,
        prUrl: pr.htmlUrl,
        title: `[${role.name}] ${taskSummary.substring(0, 60)}`,
        status: "open",
      };

      this.emitMessage({
        type: "system",
        subtype: "pr_created",
        content: `Created PR #${pr.number}: ${pr.htmlUrl}`,
      });

      return prInfo;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.emitMessage({
        type: "system",
        subtype: "pr_error",
        content: `Failed to create PR: ${errorMessage}`,
      });
      return null;
    }
  }

  /**
   * Generate a task slug from the goal for branch naming.
   */
  private generateTaskSlug(goal: string): string {
    return goal
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .substring(0, 30)
      .replace(/-+$/, "");
  }
}
