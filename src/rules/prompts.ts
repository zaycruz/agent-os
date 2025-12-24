import { getPromptRules } from "./index.js";

/**
 * Generate the rules section for agent system prompts.
 */
export function getAgentRulesPrompt(): string {
  const rules = getPromptRules();

  if (rules.length === 0) {
    return "";
  }

  const lines = ["## Mandatory Engineering Practices\n"];
  lines.push(
    "You MUST follow these practices for every task. Failure to follow them will result in task rejection.\n"
  );

  for (const rule of rules) {
    lines.push(`### ${rule.name}`);
    lines.push(rule.promptText);
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Generate a completion checklist based on rules.
 */
export function getCompletionChecklist(): string {
  const rules = getPromptRules();

  if (rules.length === 0) {
    return "";
  }

  const lines = ["## Completion Checklist\n"];
  lines.push("Before reporting task completion, verify:\n");

  for (const rule of rules) {
    lines.push(`- [ ] ${rule.name}: ${rule.description}`);
  }

  return lines.join("\n");
}

