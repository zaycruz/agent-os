# Agent Rules

Agent rules define mandatory engineering practices that all agents must follow. These rules are injected into agent system prompts and optionally verified by hooks.

## Default Rules

### Branch Workflow

**ID:** `branch-workflow`
**Enforcement:** Prompt + Hook

Agents must create a feature branch before making any file changes. Committing directly to main or master is not allowed.

**Prompt Text:**
> Before making any file changes, create a feature branch (e.g., `git checkout -b feature/<task-name>`). Never commit directly to main or master.

**Verification:**
The compliance checker verifies that the current git branch is not main/master when files have been modified.

### PR Required

**ID:** `pr-required`
**Enforcement:** Prompt only

After completing changes, agents must prepare a pull request with a clear description.

**Prompt Text:**
> After completing changes, prepare a pull request with a clear title and description summarizing what changed and why.

### Unit Tests

**ID:** `unit-tests`
**Enforcement:** Prompt + Hook

Agents must write unit tests for any new functions or modules.

**Prompt Text:**
> Write unit tests for any new functions or modules you create. Tests should cover happy paths and edge cases.

**Verification:**
The compliance checker verifies that test files were added when source files were modified.

### Integration Tests

**ID:** `integration-tests`
**Enforcement:** Prompt only

For changes affecting multiple modules or external integrations, agents should add integration tests.

**Prompt Text:**
> For changes that affect multiple modules or external integrations, add integration tests.

### Regression Tests

**ID:** `regression-tests`
**Enforcement:** Prompt only

When fixing bugs, agents should first write a test that reproduces the bug.

**Prompt Text:**
> When fixing a bug, first write a test that reproduces the bug, then fix it and verify the test passes.

### Tests Must Pass

**ID:** `tests-must-pass`
**Enforcement:** Prompt + Hook

Before reporting task completion, agents must run the test suite and ensure all tests pass.

**Prompt Text:**
> Before reporting task completion, run the test suite and ensure all tests pass. Report any failures.

**Verification:**
The compliance checker verifies that tests were run and passed.

## Rule Enforcement Levels

### Prompt Enforcement

Rules are injected into the agent's system prompt under "Mandatory Engineering Practices". Agents are instructed that failure to follow these rules will result in task rejection.

### Hook Enforcement

For rules with hook enforcement, the system verifies compliance at the end of a task:

1. **PreToolUse hooks** can block operations that violate rules
2. **Compliance checks** run after task completion to verify rules were followed
3. Non-compliant tasks may be flagged or rejected

## Compliance Context

When checking compliance, the system gathers:

```typescript
interface ComplianceContext {
  runId: string;
  agentRole: string;
  workspacePath: string;
  filesModified: string[];     // List of modified files
  testsAdded: string[];        // List of added test files
  commandsRun: string[];       // Commands executed
  gitBranch?: string;          // Current git branch
  testsPassed?: boolean;       // Test execution result
}
```

## Customizing Rules

### Adding a New Rule

1. Add the rule definition to `src/rules/index.ts`:

```typescript
{
  id: "my-rule",
  name: "My Rule",
  description: "Description of the rule",
  enforcement: "both", // "prompt" | "hook" | "both"
  promptText: "Instructions for the agent...",
  verificationHint: "How to verify compliance",
}
```

2. If using hook enforcement, add a compliance check to `src/rules/compliance.ts`:

```typescript
function checkMyRule(
  rule: AgentRule,
  context: ComplianceContext
): ComplianceResult {
  // Implement compliance logic
  return {
    ruleId: rule.id,
    ruleName: rule.name,
    passed: true,
    message: "Rule satisfied",
  };
}
```

3. Add the check to the `checkRule` switch statement.

### Workspace-Specific Rules

Future versions will support per-workspace rule configuration, allowing different projects to have different engineering practices.

## Completion Checklist

Agents receive a completion checklist generated from the rules:

```markdown
## Completion Checklist

Before reporting task completion, verify:

- [ ] Branch Workflow: Always create a feature branch before making changes
- [ ] PR Required: Raise a pull request to merge
- [ ] Unit Tests: Write unit tests for new functions/modules
- [ ] Integration Tests: Add integration tests for cross-module interactions
- [ ] Regression Tests: Add regression tests when fixing bugs
- [ ] Tests Must Pass: Run test suite and ensure all tests pass
```

## Compliance Failures

When compliance checks fail, the system:

1. Records the failure in the event log
2. Adds a journal entry for the agent
3. Reports failures to the orchestrator
4. May block run completion depending on configuration

Example failure response:

```typescript
const failures = getComplianceFailures(results);
// ["Branch Workflow: Files modified on main branch - should use feature branch"]
```

