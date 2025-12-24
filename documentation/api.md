# Agent OS API Reference

## Base URL

```
http://localhost:3000
```

## Authentication

Currently no authentication is required. API key or JWT authentication will be added in a future version.

---

## Health Check

### GET /health

Check if the service is running.

**Response**
```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

---

## Workspaces

Workspaces represent repositories that agents can work in.

### POST /workspaces

Create a new workspace.

**Request Body**
```json
{
  "name": "server-repo",
  "absolutePath": "/Users/dev/projects/my-server"
}
```

**Response** `201 Created`
```json
{
  "id": "abc123",
  "name": "server-repo",
  "absolutePath": "/Users/dev/projects/my-server",
  "createdAt": "2024-01-15T10:30:00.000Z"
}
```

### GET /workspaces

List all workspaces.

**Response**
```json
{
  "workspaces": [
    {
      "id": "abc123",
      "name": "server-repo",
      "absolutePath": "/Users/dev/projects/my-server",
      "createdAt": "2024-01-15T10:30:00.000Z"
    }
  ]
}
```

### GET /workspaces/:id

Get a workspace by ID.

**Response**
```json
{
  "id": "abc123",
  "name": "server-repo",
  "absolutePath": "/Users/dev/projects/my-server",
  "createdAt": "2024-01-15T10:30:00.000Z"
}
```

### DELETE /workspaces/:id

Delete a workspace.

**Response** `204 No Content`

---

## Runs

Runs represent orchestration sessions that coordinate agents across workspaces.

### POST /runs

Create and start a new run.

**Request Body**
```json
{
  "goal": "Add user authentication with JWT tokens",
  "workspaceIds": ["ws-server", "ws-client"],
  "agentRoles": [
    {
      "name": "server_agent",
      "workspaceId": "ws-server",
      "description": "Handles backend API changes"
    },
    {
      "name": "client_agent",
      "workspaceId": "ws-client",
      "description": "Handles frontend UI changes"
    }
  ]
}
```

**Response** `201 Created`
```json
{
  "id": "run-xyz",
  "goal": "Add user authentication with JWT tokens",
  "status": "pending",
  "agentRoles": [...],
  "summary": null,
  "createdAt": "2024-01-15T10:30:00.000Z",
  "updatedAt": "2024-01-15T10:30:00.000Z",
  "completedAt": null
}
```

### GET /runs

List all runs.

**Response**
```json
{
  "runs": [
    {
      "id": "run-xyz",
      "goal": "Add user authentication",
      "status": "completed",
      "agentRoles": [...],
      "summary": "Successfully added JWT auth...",
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T11:00:00.000Z",
      "completedAt": "2024-01-15T11:00:00.000Z"
    }
  ]
}
```

### GET /runs/:id

Get a run by ID.

**Response**
```json
{
  "id": "run-xyz",
  "goal": "Add user authentication",
  "status": "running",
  "agentRoles": [...],
  "summary": null,
  "createdAt": "2024-01-15T10:30:00.000Z",
  "updatedAt": "2024-01-15T10:35:00.000Z",
  "completedAt": null
}
```

**Run Statuses**
- `pending` - Run created but not started
- `running` - Run in progress
- `completed` - Run finished successfully
- `failed` - Run encountered an error
- `cancelled` - Run was cancelled by user

### GET /runs/:id/todos

Get todos for all agents in a run.

**Response**
```json
{
  "todos": [
    {
      "id": "todo-1",
      "agentRole": "server_agent",
      "runId": "run-xyz",
      "content": "Create JWT middleware",
      "status": "completed",
      "createdAt": "2024-01-15T10:31:00.000Z",
      "updatedAt": "2024-01-15T10:45:00.000Z",
      "blockedBy": null,
      "notes": "Added to src/middleware/auth.ts"
    }
  ]
}
```

### POST /runs/:id/cancel

Request cancellation of a running run.

**Response**
```json
{
  "message": "Run cancellation requested"
}
```

---

## Events

### GET /runs/:id/events

Server-Sent Events (SSE) stream of run events.

**Response** `text/event-stream`

Events are sent as SSE data messages:
```
data: {"id":"evt-1","runId":"run-xyz","type":"run_started","payload":{"goal":"..."}}

data: {"id":"evt-2","runId":"run-xyz","type":"agent_message","agentRole":"server_agent","payload":{"content":"..."}}

: heartbeat

data: {"id":"evt-3","runId":"run-xyz","type":"run_completed","payload":{"summary":"..."}}
```

**Event Types**
- `run_started` - Run has begun
- `run_completed` - Run finished successfully
- `run_failed` - Run encountered an error
- `run_cancelled` - Run was cancelled
- `agent_message` - Message from an agent
- `tool_use` - Agent used a tool
- `tool_result` - Tool execution result
- `handoff` - Cross-agent message
- `error` - Error occurred

### GET /runs/:id/events/history

Get all events for a run (non-streaming).

**Response**
```json
{
  "events": [
    {
      "id": "evt-1",
      "runId": "run-xyz",
      "type": "run_started",
      "agentRole": null,
      "payload": {"goal": "..."},
      "createdAt": "2024-01-15T10:30:00.000Z"
    }
  ]
}
```

---

## Journals

### GET /agents/:role/journal

Get journal entries for an agent role.

**Query Parameters**
- `limit` (optional): Maximum entries to return (default: 50)
- `type` (optional): Filter by entry type (`success`, `failure`, `insight`)

**Response**
```json
{
  "entries": [
    {
      "id": "j-1",
      "agentRole": "server_agent",
      "runId": "run-xyz",
      "timestamp": "2024-01-15T10:45:00.000Z",
      "type": "success",
      "summary": "Successfully implemented auth middleware",
      "context": "src/middleware/auth.ts",
      "lesson": "Use async error handlers",
      "tags": ["auth", "middleware"]
    }
  ]
}
```

---

## Error Responses

All error responses follow this format:

```json
{
  "error": "Error message",
  "details": [...] // Optional validation details
}
```

**Status Codes**
- `400 Bad Request` - Invalid request body or parameters
- `404 Not Found` - Resource not found
- `500 Internal Server Error` - Server error

