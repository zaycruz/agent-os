/**
 * Agent rules define mandatory engineering practices.
 * These are injected into agent prompts and verified by hooks.
 */

export interface AgentRule {
  id: string;
  name: string;
  description: string;
  enforcement: "prompt" | "hook" | "both";
  promptText: string;
  verificationHint?: string;
}

export const DEFAULT_RULES: AgentRule[] = [
  {
    id: "branch-workflow",
    name: "Branch Workflow",
    description:
      "Always create a feature branch before making changes; never commit directly to main/master",
    enforcement: "both",
    promptText: `CRITICAL: Before making any file changes:
1. Create a feature branch named after your agent role and task: \`git checkout -b <agent-role>/<task-slug>\`
   Example: \`git checkout -b backend-agent/add-user-auth\`
2. NEVER commit directly to main or master branches
3. All your commits must be on your feature branch
4. Push your branch regularly: \`git push -u origin <branch-name>\``,
    verificationHint: "Check current git branch is not main/master",
  },
  {
    id: "no-main-push",
    name: "No Direct Push to Main",
    description: "Never push directly to main/master; all changes must go through PRs",
    enforcement: "hook",
    promptText:
      "You are FORBIDDEN from pushing to main or master branch. All changes must be on a feature branch and merged via pull request.",
    verificationHint: "Block any push to main/master",
  },
  {
    id: "pr-required",
    name: "PR Required",
    description: "Create a pull request when task is complete; include description of changes",
    enforcement: "both",
    promptText: `When your task is complete:
1. Ensure all changes are committed and pushed to your feature branch
2. Create a Pull Request targeting the main branch
3. PR title should summarize the change (e.g., "Add user authentication endpoint")
4. PR description should include:
   - What changed and why
   - How to test the changes
   - Any breaking changes or dependencies
5. Do NOT merge the PR yourself - it will be reviewed and merged by the Review Agent`,
    verificationHint: "Check for PR creation",
  },
  {
    id: "unit-tests",
    name: "Unit Tests",
    description: "Write unit tests for new functions/modules",
    enforcement: "both",
    promptText:
      "Write unit tests for any new functions or modules you create. Tests should cover happy paths and edge cases.",
    verificationHint: "Check for test file additions",
  },
  {
    id: "integration-tests",
    name: "Integration Tests",
    description: "Add integration tests for cross-module interactions",
    enforcement: "prompt",
    promptText:
      "For changes that affect multiple modules or external integrations, add integration tests.",
    verificationHint: "Check for integration test additions",
  },
  {
    id: "regression-tests",
    name: "Regression Tests",
    description: "Add regression tests when fixing bugs",
    enforcement: "prompt",
    promptText:
      "When fixing a bug, first write a test that reproduces the bug, then fix it and verify the test passes.",
    verificationHint: "Check for test additions on bug-fix tasks",
  },
  {
    id: "tests-must-pass",
    name: "Tests Must Pass",
    description: "Run test suite and ensure all tests pass before completing",
    enforcement: "both",
    promptText:
      "Before reporting task completion, run the test suite and ensure all tests pass. Report any failures.",
    verificationHint: "Check test execution and results",
  },
];

/**
 * Get all enabled rules.
 */
export function getRules(): AgentRule[] {
  // In the future, this could be configurable per workspace
  return DEFAULT_RULES;
}

/**
 * Get rules that should be included in prompts.
 */
export function getPromptRules(): AgentRule[] {
  return getRules().filter(
    (r) => r.enforcement === "prompt" || r.enforcement === "both"
  );
}

/**
 * Get rules that need hook enforcement.
 */
export function getHookRules(): AgentRule[] {
  return getRules().filter(
    (r) => r.enforcement === "hook" || r.enforcement === "both"
  );
}

