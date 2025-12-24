import {
  getRunById,
  updateRunStatus,
  createEvent,
  getWorkspaceById,
} from "../store/repos.js";
import { eventEmitter } from "./EventBus.js";
import { ClaudeRunner } from "../claude/ClaudeRunner.js";
import { ReviewAgent } from "../claude/ReviewAgent.js";
import type { Run, AgentRole, Workspace } from "../types.js";
import { savePullRequest, updatePullRequestStatus } from "../store/repos.js";

interface AgentRoleWithWorkspace extends AgentRole {
  workspace: Workspace;
}

export class RunEngine {
  private runId: string;
  private cancelled = false;

  constructor(runId: string) {
    this.runId = runId;
  }

  async start(): Promise<void> {
    const run = getRunById(this.runId);
    if (!run) {
      throw new Error(`Run not found: ${this.runId}`);
    }

    // Update status to running
    updateRunStatus(this.runId, "running");

    // Emit run_started event
    const startEvent = createEvent(this.runId, "run_started", {
      goal: run.goal,
      agentRoles: run.agentRoles.map((r) => r.name),
    });
    eventEmitter.emit("event", startEvent);

    try {
      await this.executeRun(run);
    } catch (error) {
      await this.handleError(error);
    }
  }

  cancel(): void {
    this.cancelled = true;
  }

  private async executeRun(run: Run): Promise<void> {
    // Build workspace map and validate
    const rolesWithWorkspaces: AgentRoleWithWorkspace[] = [];

    for (const role of run.agentRoles) {
      const ws = getWorkspaceById(role.workspaceId);
      if (!ws) {
        throw new Error(`Workspace not found: ${role.workspaceId}`);
      }
      rolesWithWorkspaces.push({ ...role, workspace: ws });
    }

    // Create Claude runner - both orchestrator and subagents run via SDK
    const runner = new ClaudeRunner(this.runId, run.goal, rolesWithWorkspaces);

    // Execute (orchestrator agent delegates to subagents via Task tool)
    const result = await runner.execute(() => this.cancelled);

    if (this.cancelled) {
      updateRunStatus(this.runId, "cancelled");
      const cancelEvent = createEvent(this.runId, "run_cancelled", {});
      eventEmitter.emit("event", cancelEvent);
      return;
    }

    // Save any PRs created during the run
    const pullRequests = result.pullRequests || [];
    for (const pr of pullRequests) {
      savePullRequest({
        runId: this.runId,
        agentRole: pr.agentRole,
        repoFullName: pr.repoFullName,
        prNumber: pr.prNumber,
        branchName: pr.branchName,
        title: pr.title,
        status: pr.status,
      });
    }

    // If PRs were created, run the Review Agent
    if (pullRequests.length > 0 && result.success) {
      const reviewEvent = createEvent(this.runId, "review_phase_started", {
        prCount: pullRequests.length,
      });
      eventEmitter.emit("event", reviewEvent);

      const reviewAgent = new ReviewAgent(this.runId, pullRequests);
      const reviewResult = await reviewAgent.execute(() => this.cancelled);

      if (this.cancelled) {
        updateRunStatus(this.runId, "cancelled");
        const cancelEvent = createEvent(this.runId, "run_cancelled", {});
        eventEmitter.emit("event", cancelEvent);
        return;
      }

      // Update PR statuses based on review results
      for (const review of reviewResult.reviews) {
        const status = review.decision === "merge" ? "merged" : "open";
        updatePullRequestStatus(this.runId, review.prNumber, status);
      }

      // Append review summary to result
      const fullSummary = `${result.summary}\n\n${reviewResult.summary}`;
      updateRunStatus(
        this.runId,
        reviewResult.success ? "completed" : "failed",
        fullSummary
      );

      const completeEvent = createEvent(
        this.runId,
        reviewResult.success ? "run_completed" : "run_failed",
        { summary: fullSummary, reviewSummary: reviewResult.summary }
      );
      eventEmitter.emit("event", completeEvent);
    } else {
      // No PRs, just complete with original result
      const status = result.success ? "completed" : "failed";
      updateRunStatus(this.runId, status, result.summary);

      const completeEvent = createEvent(
        this.runId,
        result.success ? "run_completed" : "run_failed",
        { summary: result.summary }
      );
      eventEmitter.emit("event", completeEvent);
    }
  }

  private async handleError(error: unknown): Promise<void> {
    const errorMessage =
      error instanceof Error ? error.message : String(error);

    updateRunStatus(this.runId, "failed", errorMessage);

    const errorEvent = createEvent(this.runId, "run_failed", {
      error: errorMessage,
    });
    eventEmitter.emit("event", errorEvent);
  }
}
