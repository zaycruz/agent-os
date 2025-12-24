import { describe, it, expect } from "vitest";
import {
  getRules,
  getPromptRules,
  getHookRules,
  DEFAULT_RULES,
} from "../src/rules/index.js";
import { getAgentRulesPrompt, getCompletionChecklist } from "../src/rules/prompts.js";
import {
  checkCompliance,
  isFullyCompliant,
  getComplianceFailures,
  type ComplianceContext,
} from "../src/rules/compliance.js";

describe("Rules", () => {
  describe("Rule definitions", () => {
    it("should have default rules defined", () => {
      expect(DEFAULT_RULES.length).toBeGreaterThan(0);
    });

    it("should return all rules from getRules()", () => {
      const rules = getRules();
      expect(rules).toEqual(DEFAULT_RULES);
    });

    it("should filter prompt-enforced rules", () => {
      const promptRules = getPromptRules();
      expect(promptRules.length).toBeGreaterThan(0);
      
      for (const rule of promptRules) {
        expect(["prompt", "both"]).toContain(rule.enforcement);
      }
    });

    it("should filter hook-enforced rules", () => {
      const hookRules = getHookRules();
      expect(hookRules.length).toBeGreaterThan(0);
      
      for (const rule of hookRules) {
        expect(["hook", "both"]).toContain(rule.enforcement);
      }
    });
  });

  describe("Rule prompts", () => {
    it("should generate agent rules prompt", () => {
      const prompt = getAgentRulesPrompt();
      
      expect(prompt).toContain("Mandatory Engineering Practices");
      expect(prompt).toContain("Branch Workflow");
      expect(prompt).toContain("feature branch");
    });

    it("should generate completion checklist", () => {
      const checklist = getCompletionChecklist();
      
      expect(checklist).toContain("Completion Checklist");
      expect(checklist).toContain("[ ]");
    });
  });

  describe("Compliance checking", () => {
    it("should pass when on a feature branch", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/app.ts"],
        testsAdded: ["test/app.test.ts"],
        commandsRun: ["npm test"],
        gitBranch: "feature/new-feature",
        testsPassed: true,
      };

      const results = checkCompliance(context);
      const branchResult = results.find((r) => r.ruleId === "branch-workflow");
      
      expect(branchResult?.passed).toBe(true);
    });

    it("should fail when on main branch with modifications", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/app.ts"],
        testsAdded: [],
        commandsRun: [],
        gitBranch: "main",
        testsPassed: true,
      };

      const results = checkCompliance(context);
      const branchResult = results.find((r) => r.ruleId === "branch-workflow");
      
      expect(branchResult?.passed).toBe(false);
      expect(branchResult?.message).toContain("main");
    });

    it("should pass branch rule when no files modified", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: [],
        testsAdded: [],
        commandsRun: [],
        gitBranch: "main",
      };

      const results = checkCompliance(context);
      const branchResult = results.find((r) => r.ruleId === "branch-workflow");
      
      expect(branchResult?.passed).toBe(true);
      expect(branchResult?.message).toContain("not applicable");
    });

    it("should require tests when source files are modified", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/utils.ts"],
        testsAdded: [],
        commandsRun: [],
        gitBranch: "feature/x",
      };

      const results = checkCompliance(context);
      const testResult = results.find((r) => r.ruleId === "unit-tests");
      
      expect(testResult?.passed).toBe(false);
      expect(testResult?.message).toContain("no tests added");
    });

    it("should pass test rule when tests are added", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/utils.ts"],
        testsAdded: ["test/utils.test.ts"],
        commandsRun: [],
        gitBranch: "feature/x",
      };

      const results = checkCompliance(context);
      const testResult = results.find((r) => r.ruleId === "unit-tests");
      
      expect(testResult?.passed).toBe(true);
    });

    it("should check if tests passed", () => {
      const passingContext: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: [],
        testsAdded: [],
        commandsRun: ["npm test"],
        testsPassed: true,
      };

      const failingContext: ComplianceContext = {
        ...passingContext,
        testsPassed: false,
      };

      const passingResults = checkCompliance(passingContext);
      const testPassResult = passingResults.find(
        (r) => r.ruleId === "tests-must-pass"
      );
      expect(testPassResult?.passed).toBe(true);

      const failingResults = checkCompliance(failingContext);
      const testFailResult = failingResults.find(
        (r) => r.ruleId === "tests-must-pass"
      );
      expect(testFailResult?.passed).toBe(false);
    });

    it("should determine full compliance correctly", () => {
      const results = [
        { ruleId: "r1", ruleName: "Rule 1", passed: true, message: "" },
        { ruleId: "r2", ruleName: "Rule 2", passed: true, message: "" },
      ];

      expect(isFullyCompliant(results)).toBe(true);

      results.push({
        ruleId: "r3",
        ruleName: "Rule 3",
        passed: false,
        message: "Failed",
      });

      expect(isFullyCompliant(results)).toBe(false);
    });

    it("should get compliance failures", () => {
      const results = [
        { ruleId: "r1", ruleName: "Rule 1", passed: true, message: "OK" },
        { ruleId: "r2", ruleName: "Rule 2", passed: false, message: "Missing X" },
        { ruleId: "r3", ruleName: "Rule 3", passed: false, message: "Missing Y" },
      ];

      const failures = getComplianceFailures(results);
      
      expect(failures).toHaveLength(2);
      expect(failures[0]).toContain("Rule 2");
      expect(failures[1]).toContain("Rule 3");
    });

    it("should detect dangerous push to main", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: [],
        testsAdded: [],
        commandsRun: ["git push origin main"],
        gitBranch: "feature/x",
      };

      const results = checkCompliance(context);
      const noMainPushResult = results.find((r) => r.ruleId === "no-main-push");
      
      expect(noMainPushResult?.passed).toBe(false);
      expect(noMainPushResult?.message).toContain("protected branch");
    });

    it("should pass no-main-push when pushing to feature branch", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/app.ts"],
        testsAdded: ["test/app.test.ts"],
        commandsRun: ["git push origin feature/new-feature"],
        gitBranch: "feature/new-feature",
      };

      const results = checkCompliance(context);
      const noMainPushResult = results.find((r) => r.ruleId === "no-main-push");
      
      expect(noMainPushResult?.passed).toBe(true);
    });

    it("should require PR when files are modified", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/app.ts"],
        testsAdded: ["test/app.test.ts"],
        commandsRun: [],
        gitBranch: "feature/x",
        prCreated: false,
      };

      const results = checkCompliance(context);
      const prResult = results.find((r) => r.ruleId === "pr-required");
      
      expect(prResult?.passed).toBe(false);
      expect(prResult?.message).toContain("no PR was created");
    });

    it("should pass PR rule when PR is created", () => {
      const context: ComplianceContext = {
        runId: "run-1",
        agentRole: "agent",
        workspacePath: "/path/to/repo",
        filesModified: ["src/app.ts"],
        testsAdded: ["test/app.test.ts"],
        commandsRun: [],
        gitBranch: "feature/x",
        prCreated: true,
        prUrl: "https://github.com/owner/repo/pull/42",
      };

      const results = checkCompliance(context);
      const prResult = results.find((r) => r.ruleId === "pr-required");
      
      expect(prResult?.passed).toBe(true);
      expect(prResult?.message).toContain("https://github.com");
    });
  });
});

