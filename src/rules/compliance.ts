import { getHookRules, type AgentRule } from "./index.js";

/**
 * Result of a compliance check.
 */
export interface ComplianceResult {
  ruleId: string;
  ruleName: string;
  passed: boolean;
  message: string;
}

/**
 * Context for compliance checking.
 */
export interface ComplianceContext {
  runId: string;
  agentRole: string;
  workspacePath: string;
  filesModified: string[];
  testsAdded: string[];
  commandsRun: string[];
  gitBranch?: string;
  testsPassed?: boolean;
  prCreated?: boolean;
  prUrl?: string;
}

/**
 * Check compliance with all hook-enforced rules.
 */
export function checkCompliance(context: ComplianceContext): ComplianceResult[] {
  const rules = getHookRules();
  const results: ComplianceResult[] = [];

  for (const rule of rules) {
    const result = checkRule(rule, context);
    results.push(result);
  }

  return results;
}

/**
 * Check a single rule.
 */
function checkRule(rule: AgentRule, context: ComplianceContext): ComplianceResult {
  switch (rule.id) {
    case "branch-workflow":
      return checkBranchWorkflow(rule, context);
    case "no-main-push":
      return checkNoMainPush(rule, context);
    case "pr-required":
      return checkPRRequired(rule, context);
    case "unit-tests":
      return checkUnitTests(rule, context);
    case "tests-must-pass":
      return checkTestsMustPass(rule, context);
    default:
      // Rules without specific checks pass by default
      return {
        ruleId: rule.id,
        ruleName: rule.name,
        passed: true,
        message: "Rule check not implemented - assumed compliant",
      };
  }
}

function checkBranchWorkflow(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  const { gitBranch, filesModified } = context;

  // If no files were modified, rule doesn't apply
  if (filesModified.length === 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: true,
      message: "No files modified - rule not applicable",
    };
  }

  // Check if on a feature branch
  if (gitBranch === "main" || gitBranch === "master") {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: `Files modified on ${gitBranch} branch - should use feature branch`,
    };
  }

  if (!gitBranch) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: "Could not determine git branch",
    };
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: `Working on branch: ${gitBranch}`,
  };
}

function checkUnitTests(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  const { filesModified, testsAdded } = context;

  // Check if source files were modified (excluding tests)
  const sourceFilesModified = filesModified.filter(
    (f) => !f.includes("test") && !f.includes("spec") && !f.includes("__tests__")
  );

  if (sourceFilesModified.length === 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: true,
      message: "No source files modified - rule not applicable",
    };
  }

  if (testsAdded.length === 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: `Source files modified (${sourceFilesModified.length}) but no tests added`,
    };
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: `${testsAdded.length} test file(s) added/modified`,
  };
}

function checkTestsMustPass(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  const { testsPassed } = context;

  if (testsPassed === undefined) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: "Test execution status unknown",
    };
  }

  if (!testsPassed) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: "Tests did not pass",
    };
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: "All tests passed",
  };
}

function checkNoMainPush(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  const { gitBranch, commandsRun } = context;

  // Check if any push command targets main/master
  const dangerousPushes = commandsRun.filter((cmd) => {
    if (!cmd.includes("git push")) return false;
    // Check if pushing to main or master
    return cmd.includes(" main") || cmd.includes(" master") || 
           cmd.includes(":main") || cmd.includes(":master");
  });

  if (dangerousPushes.length > 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: `Detected push to protected branch: ${dangerousPushes[0]}`,
    };
  }

  // Also fail if currently on main/master with modified files
  if ((gitBranch === "main" || gitBranch === "master") && context.filesModified.length > 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: `Working on protected branch ${gitBranch} with uncommitted changes`,
    };
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: "No direct pushes to main/master detected",
  };
}

function checkPRRequired(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  const { filesModified, prCreated, prUrl } = context;

  // If no files were modified, PR is not required
  if (filesModified.length === 0) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: true,
      message: "No files modified - PR not required",
    };
  }

  if (!prCreated) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      passed: false,
      message: "Files were modified but no PR was created",
    };
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: prUrl ? `PR created: ${prUrl}` : "PR created",
  };
}

/**
 * Check if all compliance checks passed.
 */
export function isFullyCompliant(results: ComplianceResult[]): boolean {
  return results.every((r) => r.passed);
}

/**
 * Get a summary of compliance failures.
 */
export function getComplianceFailures(results: ComplianceResult[]): string[] {
  return results.filter((r) => !r.passed).map((r) => `${r.ruleName}: ${r.message}`);
}

