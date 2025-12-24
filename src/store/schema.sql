-- Workspaces
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  absolute_path TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Runs
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  agent_roles TEXT NOT NULL, -- JSON array
  summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at);

-- Run Events
CREATE TABLE IF NOT EXISTS run_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  type TEXT NOT NULL,
  agent_role TEXT,
  payload TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_run_events_run_id ON run_events(run_id);
CREATE INDEX IF NOT EXISTS idx_run_events_type ON run_events(type);

-- Handoffs
CREATE TABLE IF NOT EXISTS handoffs (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_handoffs_run_id ON handoffs(run_id);
CREATE INDEX IF NOT EXISTS idx_handoffs_to_agent ON handoffs(to_agent);

-- Journal Entries
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  agent_role TEXT NOT NULL,
  run_id TEXT NOT NULL,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  context TEXT NOT NULL,
  lesson TEXT NOT NULL,
  tags TEXT NOT NULL, -- JSON array
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_journal_agent_role ON journal_entries(agent_role);
CREATE INDEX IF NOT EXISTS idx_journal_type ON journal_entries(type);
CREATE INDEX IF NOT EXISTS idx_journal_timestamp ON journal_entries(timestamp);

-- Agent Todos
CREATE TABLE IF NOT EXISTS agent_todos (
  id TEXT PRIMARY KEY,
  agent_role TEXT NOT NULL,
  run_id TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  blocked_by TEXT,
  notes TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked_by) REFERENCES agent_todos(id)
);

CREATE INDEX IF NOT EXISTS idx_agent_todos_run_id ON agent_todos(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_todos_agent_role ON agent_todos(agent_role);
CREATE INDEX IF NOT EXISTS idx_agent_todos_status ON agent_todos(status);

-- GitHub Token (singleton - only one token stored at a time)
CREATE TABLE IF NOT EXISTS github_tokens (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- API Keys (for various services)
CREATE TABLE IF NOT EXISTS api_keys (
  key_name TEXT PRIMARY KEY,
  key_value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pull Requests created by agents
CREATE TABLE IF NOT EXISTS pull_requests (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  repo_full_name TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  branch_name TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  merged_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pull_requests_run_id ON pull_requests(run_id);
CREATE INDEX IF NOT EXISTS idx_pull_requests_status ON pull_requests(status);

