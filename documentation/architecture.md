# Agent OS Architecture

## Overview

Agent OS is an API-first orchestration service that coordinates multi-repository tasks using the Claude Agent SDK. Both the orchestrator and subagents run on the same runtime - the Claude Agent SDK.

## Core Principles

1. **Unified runtime**: The orchestrator is itself a Claude agent that delegates to subagents via the Task tool. No separate "local orchestrator" logic.

2. **Orchestrator-mediated communication**: Subagents never communicate directly. The orchestrator agent coordinates all cross-repo work.

3. **Explicit workspaces**: Each subagent is assigned a registered workspace (repository path) and hooks enforce that agents can only modify files within their assigned workspace.

4. **Per-agent state**: Each agent maintains a persistent journal (learnings from past runs) that is injected into their context.

5. **Rule enforcement**: Mandatory engineering practices (testing, branching, PRs) are injected into agent prompts and verified by hooks.

6. **Persistence**: All run state, events, and handoffs are persisted to SQLite for auditability and recovery.

## Architecture Diagram

```
                    +------------------+
                    |      User        |
                    +--------+---------+
                             |
                             v
                    +------------------+
                    |   API (Fastify)  |
                    +--------+---------+
                             |
              +--------------+--------------+
              |                             |
              v                             v
     +----------------+            +----------------+
     |   Run Engine   |            |   SQLite DB    |
     +-------+--------+            +----------------+
             |                            ^
             v                            |
     +----------------+                   |
     | Claude Agent   |                   |
     | SDK Runtime    |-------------------+
     +-------+--------+
             |
             | (Task tool)
    +--------+--------+
    |        |        |
    v        v        v
+------+ +------+ +------+
|Sub-  | |Sub-  | |Sub-  |
|agent | |agent | |agent |
|  A   | |  B   | |  C   |
+------+ +------+ +------+
    |        |        |
    v        v        v
+------+ +------+ +------+
|Repo A| |Repo B| |Repo C|
+------+ +------+ +------+
```

## How It Works

### Run Execution Flow

1. **User creates a run** via `POST /api/runs` with:
   - A goal (what to accomplish)
   - Workspace IDs (which repos to work in)
   - Agent roles (named agents, each assigned a workspace)

2. **RunEngine starts** and builds the ClaudeRunner with:
   - Orchestrator prompt (goal + available subagents)
   - Subagent definitions (workspace path + tools + rules)
   - Hooks for path enforcement and audit logging

3. **ClaudeRunner executes** a single Claude Agent SDK session:
   - The orchestrator agent analyzes the goal
   - Uses the `Task` tool to delegate work to subagents
   - Subagents execute in their assigned workspaces
   - Results flow back to the orchestrator
   - Orchestrator coordinates cross-repo dependencies

4. **Events are streamed** via SSE to connected clients

5. **Run completes** with a summary of what was accomplished

### The Orchestrator Agent

The orchestrator is a Claude agent with access to:
- `Read`, `Glob`, `Grep` - for understanding context
- `Bash` - for running commands
- `Task` - for delegating to subagents

Its prompt instructs it to:
1. Break down the goal into tasks
2. Delegate to appropriate subagents
3. Handle cross-repo coordination
4. Provide a final summary

### Subagents

Each subagent is defined with:
- A name (e.g., `server_agent`, `client_agent`)
- A workspace path (the repo it can modify)
- Tools: `Read`, `Write`, `Edit`, `Bash`, `Glob`, `Grep`
- Engineering rules injected into its prompt
- Recent journal entries for context

Subagents can only modify files within their assigned workspace (enforced by hooks).

## Components

### API Layer (`src/server.ts`, `src/routes/`)

Fastify-based HTTP API providing:
- Workspace management (CRUD + GitHub clone)
- Run management (create, status, cancel)
- Event streaming (SSE)
- Journal access
- Sandbox management (Docker)

### Run Engine (`src/orchestrator/RunEngine.ts`)

Minimal orchestration:
1. Validates run configuration
2. Builds agent configurations
3. Creates ClaudeRunner
4. Handles completion/failure states

### Claude Runner (`src/claude/ClaudeRunner.ts`)

Wraps the Claude Agent SDK:
- Builds orchestrator prompt
- Defines subagents
- Configures hooks
- Streams events to persistence
- Falls back to mock mode if SDK not installed

### Hooks (`src/claude/hooks.ts`)

Safety and audit hooks:
- **Path enforcement**: Blocks writes outside workspace
- **Audit logging**: Records all tool use
- **Journal hooks**: Records successes/failures

### Handoff System (`src/orchestrator/Handoff.ts`)

For explicit cross-agent messages (optional):
- Validates handoff format
- Persists to database
- Can be queried by orchestrator

### Rules System (`src/rules/`)

Engineering practice enforcement:
- Rule definitions (testing, branching, PRs)
- Prompt injection
- Compliance checking

### State Management (`src/state/`)

- **Journal**: Per-agent learning persistence
- **TodoList**: Task tracking during runs

### Persistence (`src/store/`)

SQLite storage for:
- Workspaces
- Runs and status
- Events (audit trail)
- Handoffs
- Journal entries
- Agent todos
- GitHub tokens

## Docker Sandboxes

For isolated execution, agents can run in Docker containers:

1. Workspace is mounted at `/workspace`
2. Commands execute in container
3. Container lifecycle managed by SandboxManager

This is optional - agents can also run directly on the host.

## Safety Boundaries

### Path Enforcement

The `createPathEnforcementHook` blocks Edit/Write operations outside the agent's assigned workspace:
1. Resolves target path to absolute
2. Checks if within allowed workspace
3. Blocks with error if outside

### Audit Logging

All file modifications and commands are logged to the event stream for post-run review.

## Extension Points

### Custom Rules

Add rules in `src/rules/index.ts`:
1. Define rule with ID, name, prompt text
2. Add compliance check if needed
3. Rules are injected into all agent prompts

### Custom Hooks

Add hooks in `src/claude/hooks.ts`:
1. Create hook function
2. Add to `buildAgentHooks` configuration
3. Use matchers to target specific tools

### Alternative Backends

The ClaudeRunner can be extended to support:
- Different Claude models
- Alternative AI providers (with adapter)
- Custom tool implementations
