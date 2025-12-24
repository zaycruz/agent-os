import { createEvent, getApiKey, getGitHubToken } from "../store/repos.js";
import { eventEmitter } from "../orchestrator/EventBus.js";
import { createGitHubClient, type GitHubClient } from "../github/client.js";
import type { PullRequestInfo } from "./ClaudeRunner.js";

/**
 * Result of a PR review.
 */
export interface ReviewResult {
  prNumber: number;
  prUrl: string;
  decision: "approve" | "request_changes" | "merge" | "conflict";
  comment: string;
  conflictsWith?: number[];
}

/**
 * Result from the Review Agent's run.
 */
export interface ReviewAgentResult {
  success: boolean;
  summary: string;
  reviews: ReviewResult[];
  mergedPRs: number[];
  conflictingPRs: number[];
}

/**
 * ReviewAgent handles reviewing PRs created by worker agents,
 * detecting conflicts, and merging clean PRs.
 */
export class ReviewAgent {
  private runId: string;
  private pullRequests: PullRequestInfo[];
  private githubClient: GitHubClient | null = null;

  constructor(runId: string, pullRequests: PullRequestInfo[]) {
    this.runId = runId;
    this.pullRequests = pullRequests;
  }

  /**
   * Execute the review process for all PRs.
   */
  async execute(isCancelled: () => boolean): Promise<ReviewAgentResult> {
    // Initialize GitHub client
    const tokenData = getGitHubToken();
    if (!tokenData) {
      return {
        success: false,
        summary: "No GitHub token configured - cannot review PRs",
        reviews: [],
        mergedPRs: [],
        conflictingPRs: [],
      };
    }

    this.githubClient = createGitHubClient(tokenData.token);

    if (this.pullRequests.length === 0) {
      return {
        success: true,
        summary: "No PRs to review",
        reviews: [],
        mergedPRs: [],
        conflictingPRs: [],
      };
    }

    this.emitEvent("review_started", {
      prCount: this.pullRequests.length,
    });

    const reviews: ReviewResult[] = [];
    const mergedPRs: number[] = [];
    const conflictingPRs: number[] = [];

    try {
      // First pass: Check each PR for mergeability and get details
      const prDetails = await this.fetchPRDetails();

      if (isCancelled()) {
        return {
          success: false,
          summary: "Review cancelled",
          reviews: [],
          mergedPRs: [],
          conflictingPRs: [],
        };
      }

      // Second pass: Analyze PRs for conflicts with each other
      const conflictMap = await this.detectConflicts(prDetails);

      // Third pass: Review and potentially merge each PR
      for (const prInfo of this.pullRequests) {
        if (isCancelled()) break;

        const [owner, repo] = prInfo.repoFullName.split("/");
        const conflicts = conflictMap.get(prInfo.prNumber) || [];

        if (conflicts.length > 0) {
          // Has conflicts with other PRs
          conflictingPRs.push(prInfo.prNumber);
          
          const reviewResult = await this.reviewWithConflicts(
            owner,
            repo,
            prInfo,
            conflicts
          );
          reviews.push(reviewResult);
        } else {
          // No conflicts, proceed with review
          const reviewResult = await this.reviewAndMergePR(
            owner,
            repo,
            prInfo
          );
          reviews.push(reviewResult);

          if (reviewResult.decision === "merge") {
            mergedPRs.push(prInfo.prNumber);
          }
        }
      }

      // Generate summary
      const summary = this.generateSummary(reviews, mergedPRs, conflictingPRs);

      this.emitEvent("review_completed", {
        mergedCount: mergedPRs.length,
        conflictCount: conflictingPRs.length,
        summary,
      });

      return {
        success: true,
        summary,
        reviews,
        mergedPRs,
        conflictingPRs,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      this.emitEvent("review_error", { error: errorMessage });

      return {
        success: false,
        summary: `Review failed: ${errorMessage}`,
        reviews,
        mergedPRs,
        conflictingPRs,
      };
    }
  }

  /**
   * Fetch detailed PR information for all PRs.
   */
  private async fetchPRDetails(): Promise<
    Map<
      number,
      {
        mergeable: boolean | null;
        files: string[];
        additions: number;
        deletions: number;
      }
    >
  > {
    const details = new Map<
      number,
      {
        mergeable: boolean | null;
        files: string[];
        additions: number;
        deletions: number;
      }
    >();

    for (const prInfo of this.pullRequests) {
      const [owner, repo] = prInfo.repoFullName.split("/");

      try {
        const pr = await this.githubClient!.getPullRequest(
          owner,
          repo,
          prInfo.prNumber
        );

        const files = await this.githubClient!.getPullRequestFiles(
          owner,
          repo,
          prInfo.prNumber
        );

        details.set(prInfo.prNumber, {
          mergeable: pr.mergeable,
          files: files.map((f) => f.filename),
          additions: pr.additions,
          deletions: pr.deletions,
        });

        this.emitEvent("pr_analyzed", {
          prNumber: prInfo.prNumber,
          mergeable: pr.mergeable,
          fileCount: files.length,
        });
      } catch (error) {
        // Log error but continue with other PRs
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        this.emitEvent("pr_analysis_error", {
          prNumber: prInfo.prNumber,
          error: errorMessage,
        });
      }
    }

    return details;
  }

  /**
   * Detect conflicts between PRs (PRs that modify the same files).
   */
  private async detectConflicts(
    prDetails: Map<
      number,
      {
        mergeable: boolean | null;
        files: string[];
        additions: number;
        deletions: number;
      }
    >
  ): Promise<Map<number, number[]>> {
    const conflictMap = new Map<number, number[]>();
    const prNumbers = Array.from(prDetails.keys());

    for (let i = 0; i < prNumbers.length; i++) {
      const pr1 = prNumbers[i];
      const pr1Details = prDetails.get(pr1);
      if (!pr1Details) continue;

      const conflicts: number[] = [];

      for (let j = i + 1; j < prNumbers.length; j++) {
        const pr2 = prNumbers[j];
        const pr2Details = prDetails.get(pr2);
        if (!pr2Details) continue;

        // Check for overlapping files
        const overlapping = pr1Details.files.filter((f) =>
          pr2Details.files.includes(f)
        );

        if (overlapping.length > 0) {
          conflicts.push(pr2);

          // Also add pr1 to pr2's conflicts
          const pr2Conflicts = conflictMap.get(pr2) || [];
          pr2Conflicts.push(pr1);
          conflictMap.set(pr2, pr2Conflicts);

          this.emitEvent("conflict_detected", {
            pr1,
            pr2,
            overlappingFiles: overlapping,
          });
        }
      }

      if (conflicts.length > 0) {
        const existing = conflictMap.get(pr1) || [];
        conflictMap.set(pr1, [...existing, ...conflicts]);
      }
    }

    return conflictMap;
  }

  /**
   * Review a PR that has conflicts with other PRs.
   */
  private async reviewWithConflicts(
    owner: string,
    repo: string,
    prInfo: PullRequestInfo,
    conflicts: number[]
  ): Promise<ReviewResult> {
    const comment = `This PR has potential conflicts with the following PRs: ${conflicts
      .map((n) => `#${n}`)
      .join(", ")}. Manual review required to determine merge order.`;

    try {
      await this.githubClient!.createPullRequestReview(
        owner,
        repo,
        prInfo.prNumber,
        {
          body: comment,
          event: "COMMENT",
        }
      );

      this.emitEvent("pr_review_posted", {
        prNumber: prInfo.prNumber,
        decision: "conflict",
      });
    } catch (error) {
      // Log but continue
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.emitEvent("review_post_error", {
        prNumber: prInfo.prNumber,
        error: errorMessage,
      });
    }

    return {
      prNumber: prInfo.prNumber,
      prUrl: prInfo.prUrl,
      decision: "conflict",
      comment,
      conflictsWith: conflicts,
    };
  }

  /**
   * Review and potentially merge a PR without conflicts.
   */
  private async reviewAndMergePR(
    owner: string,
    repo: string,
    prInfo: PullRequestInfo
  ): Promise<ReviewResult> {
    // Use Claude to analyze the PR if API key is available
    const apiKey = getApiKey("ANTHROPIC_API_KEY");
    let aiReview = "";

    if (apiKey) {
      try {
        aiReview = await this.getAIReview(owner, repo, prInfo);
      } catch {
        // Continue without AI review
      }
    }

    // Get PR details to check mergeability
    try {
      const pr = await this.githubClient!.getPullRequest(
        owner,
        repo,
        prInfo.prNumber
      );

      if (pr.mergeable === false) {
        const comment = `Cannot merge: PR has merge conflicts with the base branch. Please rebase or resolve conflicts.\n\n${aiReview}`;

        await this.githubClient!.createPullRequestReview(
          owner,
          repo,
          prInfo.prNumber,
          {
            body: comment,
            event: "REQUEST_CHANGES",
          }
        );

        return {
          prNumber: prInfo.prNumber,
          prUrl: prInfo.prUrl,
          decision: "request_changes",
          comment,
        };
      }

      // PR is mergeable - approve and merge
      const approvalComment = aiReview || "Automated review: Changes look good. Merging.";

      await this.githubClient!.createPullRequestReview(
        owner,
        repo,
        prInfo.prNumber,
        {
          body: approvalComment,
          event: "APPROVE",
        }
      );

      // Merge the PR
      await this.githubClient!.mergePullRequest(owner, repo, prInfo.prNumber, {
        commitTitle: `Merge PR #${prInfo.prNumber}: ${prInfo.title}`,
        mergeMethod: "squash",
      });

      this.emitEvent("pr_merged", {
        prNumber: prInfo.prNumber,
        prUrl: prInfo.prUrl,
      });

      // Clean up the branch
      try {
        await this.githubClient!.deleteBranch(owner, repo, prInfo.branchName);
      } catch {
        // Branch deletion is optional
      }

      return {
        prNumber: prInfo.prNumber,
        prUrl: prInfo.prUrl,
        decision: "merge",
        comment: approvalComment,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      return {
        prNumber: prInfo.prNumber,
        prUrl: prInfo.prUrl,
        decision: "request_changes",
        comment: `Review error: ${errorMessage}`,
      };
    }
  }

  /**
   * Get an AI-powered review of the PR changes.
   */
  private async getAIReview(
    owner: string,
    repo: string,
    prInfo: PullRequestInfo
  ): Promise<string> {
    const apiKey = getApiKey("ANTHROPIC_API_KEY");
    if (!apiKey) return "";

    try {
      const { Anthropic } = await import("@anthropic-ai/sdk");
      const client = new Anthropic({ apiKey });

      // Get the PR diff
      const diff = await this.githubClient!.getPullRequestDiff(
        owner,
        repo,
        prInfo.prNumber
      );

      const response = await client.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1024,
        system:
          "You are a code reviewer. Provide a brief, constructive review of the changes. Focus on: code quality, potential bugs, and suggestions for improvement. Be concise.",
        messages: [
          {
            role: "user",
            content: `Review this PR:\n\nTitle: ${prInfo.title}\n\nDiff:\n\`\`\`\n${diff.substring(0, 10000)}\n\`\`\``,
          },
        ],
      });

      return response.content
        .filter((c) => c.type === "text")
        .map((c) => (c as { type: "text"; text: string }).text)
        .join("\n");
    } catch {
      return "";
    }
  }

  /**
   * Generate a summary of all reviews.
   */
  private generateSummary(
    reviews: ReviewResult[],
    mergedPRs: number[],
    conflictingPRs: number[]
  ): string {
    const lines: string[] = [];

    lines.push(`## Review Summary`);
    lines.push(``);
    lines.push(`- **Total PRs reviewed**: ${reviews.length}`);
    lines.push(`- **Merged**: ${mergedPRs.length}`);
    lines.push(`- **Conflicts detected**: ${conflictingPRs.length}`);
    lines.push(``);

    if (mergedPRs.length > 0) {
      lines.push(`### Merged PRs`);
      for (const review of reviews.filter((r) => r.decision === "merge")) {
        lines.push(`- PR #${review.prNumber}: ${review.prUrl}`);
      }
      lines.push(``);
    }

    if (conflictingPRs.length > 0) {
      lines.push(`### PRs with Conflicts (manual review required)`);
      for (const review of reviews.filter((r) => r.decision === "conflict")) {
        lines.push(
          `- PR #${review.prNumber} conflicts with: ${review.conflictsWith?.map((n) => `#${n}`).join(", ")}`
        );
      }
      lines.push(``);
    }

    const changesRequested = reviews.filter(
      (r) => r.decision === "request_changes"
    );
    if (changesRequested.length > 0) {
      lines.push(`### PRs Requiring Changes`);
      for (const review of changesRequested) {
        lines.push(`- PR #${review.prNumber}: ${review.comment.substring(0, 100)}...`);
      }
    }

    return lines.join("\n");
  }

  /**
   * Emit an event for the review process.
   */
  private emitEvent(
    subtype: string,
    data: Record<string, unknown>
  ): void {
    const event = createEvent(
      this.runId,
      "review_agent",
      {
        subtype,
        ...data,
      },
      "review_agent"
    );

    eventEmitter.emit("event", event);
  }
}

