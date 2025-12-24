# Agent OS

An API-first agent orchestration service for coordinating multi-repository tasks using the Claude Agent SDK.

## Features

- **Multi-repo coordination**: Orchestrate agents across multiple repositories with a single goal
- **Orchestrator-mediated communication**: Subagents communicate through a central orchestrator for auditability and control
- **Workspace isolation**: Agents can only modify files within their assigned workspaces
- **Persistent state**: Run history, events, and agent journals are persisted to SQLite
- **Engineering rules**: Enforce testing, branching, and PR workflows
- **Real-time streaming**: SSE-based event streaming for run progress
- **GitHub integration**: Clone repositories directly from GitHub with PAT authentication
- **Docker sandboxes**: Run agents in isolated Docker containers
- **Web UI**: Minimal dashboard for managing workspaces and runs

## Quick Start

### Prerequisites

- Node.js 20+
- npm
- Docker (for sandbox execution)
- Claude Code CLI (optional, for real execution)

### Installation

```bash
# Install backend dependencies
npm install

# Install UI dependencies
cd ui && npm install && cd ..
```

### Configuration

Set your Anthropic API key:

```bash
export ANTHROPIC_API_KEY=your-api-key
```

### Running

Development mode with hot reload:

```bash
# Terminal 1: Start API server
npm run dev

# Terminal 2: Start UI dev server
npm run dev:ui
```

Then open http://localhost:5173 for the UI.

Production build:

```bash
npm run build
npm run build:ui
npm start
```

The production server serves both the API and UI on port 3000.

### Testing

```bash
npm test
```

## Usage

### Via Web UI

1. Open http://localhost:5173 (dev) or http://localhost:3000 (production)
2. Go to Settings and configure your GitHub token
3. Go to Workspaces and clone repositories or add local paths
4. Go to Runs and create a new run with your goal

### Via API

#### 1. Configure GitHub (optional)

```bash
curl -X POST http://localhost:3000/api/github/token \
  -H "Content-Type: application/json" \
  -d '{"token": "ghp_your_token_here"}'
```

#### 2. Clone from GitHub

```bash
curl -X POST http://localhost:3000/api/github/clone \
  -H "Content-Type: application/json" \
  -d '{"fullName": "owner/repo"}'
```

Or add a local path:

```bash
curl -X POST http://localhost:3000/api/workspaces \
  -H "Content-Type: application/json" \
  -d '{"name": "my-project", "absolutePath": "/path/to/project"}'
```

#### 3. Create a Run

```bash
curl -X POST http://localhost:3000/api/runs \
  -H "Content-Type: application/json" \
  -d '{
    "goal": "Add JWT authentication to the API",
    "workspaceIds": ["<workspace-id>"],
    "agentRoles": [
      {"name": "backend_agent", "workspaceId": "<workspace-id>"}
    ]
  }'
```

#### 4. Stream Events

```bash
curl -N http://localhost:3000/api/runs/<run-id>/events
```

## API Reference

See [documentation/api.md](documentation/api.md) for the complete API reference.

### New Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/github/token` | Set GitHub PAT |
| GET | `/api/github/user` | Get authenticated GitHub user |
| DELETE | `/api/github/token` | Remove GitHub token |
| GET | `/api/github/repos` | List user's repositories |
| GET | `/api/github/repos/search?q=query` | Search repositories |
| POST | `/api/github/clone` | Clone repo and create workspace |
| GET | `/api/sandbox/status` | Check Docker availability |
| POST | `/api/runs/:id/agents/:role/sandbox` | Start agent sandbox |
| POST | `/api/runs/:id/agents/:role/sandbox/exec` | Execute command in sandbox |
| DELETE | `/api/runs/:id/agents/:role/sandbox` | Stop sandbox |

## Architecture

See [documentation/architecture.md](documentation/architecture.md) for detailed architecture documentation.

## Project Structure

```
agent-os/
  src/
    server.ts              # Fastify app + static file serving
    types.ts               # Zod schemas
    routes/
      workspaces.ts        # Workspace CRUD
      runs.ts              # Run management
      events.ts            # SSE streaming
      journals.ts          # Agent journals
      github.ts            # GitHub integration
      sandbox.ts           # Docker sandbox management
    orchestrator/
      RunEngine.ts         # Run lifecycle
      Handoff.ts           # Cross-agent messages
      EventBus.ts          # Event emitter
    claude/
      ClaudeRunner.ts      # SDK integration
      agents.ts            # Agent definitions
      hooks.ts             # Safety hooks
    github/
      client.ts            # GitHub API client
    docker/
      sandbox.ts           # Docker container management
    rules/                 # Engineering rules
    state/                 # Journal + TodoList
    store/                 # SQLite persistence
  ui/
    src/
      components/          # React components
      pages/               # Dashboard, Workspaces, Runs, Settings
      hooks/               # useApi, useEventStream
  test/                    # Vitest tests (63 tests)
  documentation/           # Architecture, API, rules docs
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 3000 |
| `HOST` | Server host | 0.0.0.0 |
| `DB_PATH` | SQLite database path | agent-os.db |
| `LOG_LEVEL` | Logging level | info |
| `ANTHROPIC_API_KEY` | Anthropic API key | (required) |
| `WORKSPACES_DIR` | Directory for cloned repos | ./workspaces |
| `AGENT_SANDBOX_IMAGE` | Default Docker image | node:20-slim |

## Development

### Type Checking

```bash
npm run typecheck
```

### Linting

```bash
npm run lint
```

### UI Development

The UI uses Vite with React. In development mode, it proxies API requests to the backend:

```bash
cd ui
npm run dev
```

## License

MIT
