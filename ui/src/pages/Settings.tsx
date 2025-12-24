import { useState, useEffect } from "react";
import { useApi, apiPost, apiDelete } from "../hooks/useApi";
import "./Settings.css";

interface GitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string;
}

interface DockerStatus {
  dockerAvailable: boolean;
  message: string;
}

interface ApiKeyConfig {
  keyName: string;
  name: string;
  description: string;
  required: boolean;
  placeholder: string;
  configured: boolean;
  updatedAt: string | null;
}

function Settings() {
  const { data: userData, loading: userLoading, refetch: refetchUser } = useApi<{ user: GitHubUser }>("/github/user");
  const { data: dockerData, loading: dockerLoading } = useApi<DockerStatus>("/sandbox/status");
  const { data: apiKeysData, loading: apiKeysLoading, refetch: refetchApiKeys } = useApi<{ keys: ApiKeyConfig[] }>("/settings/api-keys");

  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // API key form state
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [keyValue, setKeyValue] = useState("");
  const [keySubmitting, setKeySubmitting] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ keyName: string; valid: boolean; message: string } | null>(null);

  const githubUser = userData?.user;
  const dockerStatus = dockerData;
  const apiKeys = apiKeysData?.keys || [];

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      await apiPost("/github/token", { token });
      setToken("");
      setSuccess("GitHub token saved successfully");
      refetchUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save token");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveToken = async () => {
    if (!confirm("Remove GitHub token?")) return;

    try {
      await apiDelete("/github/token");
      refetchUser();
      setSuccess("GitHub token removed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove token");
    }
  };

  const handleSaveApiKey = async (keyName: string) => {
    setKeySubmitting(true);
    setKeyError(null);

    try {
      await apiPost("/settings/api-keys", { keyName, keyValue });
      setEditingKey(null);
      setKeyValue("");
      refetchApiKeys();
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : "Failed to save API key");
    } finally {
      setKeySubmitting(false);
    }
  };

  const handleDeleteApiKey = async (keyName: string) => {
    if (!confirm(`Remove ${keyName}?`)) return;

    try {
      await apiDelete(`/settings/api-keys/${keyName}`);
      refetchApiKeys();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  const handleTestApiKey = async (keyName: string) => {
    setTestingKey(keyName);
    setTestResult(null);

    try {
      const result = await apiPost<{ valid: boolean; message: string }>(
        `/settings/api-keys/${keyName}/test`,
        {}
      );
      setTestResult({ keyName, ...result });
    } catch (err) {
      setTestResult({
        keyName,
        valid: false,
        message: err instanceof Error ? err.message : "Test failed",
      });
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <div className="settings-page">
      <header className="page-header">
        <h1>Settings</h1>
        <p className="page-subtitle">Configure Agent OS integrations</p>
      </header>

      {/* API Keys Section */}
      <section className="settings-section">
        <h2>API Keys</h2>
        <p className="section-desc">
          Configure API keys for AI services used by Agent OS.
        </p>

        {apiKeysLoading ? (
          <div className="loading">Loading API keys...</div>
        ) : (
          <div className="api-keys-list">
            {apiKeys.map((key) => (
              <div key={key.keyName} className="api-key-item">
                <div className="api-key-header">
                  <div className="api-key-info">
                    <span className="api-key-name">{key.name}</span>
                    {key.required && <span className="required-badge">Required</span>}
                    <span className={`status-indicator ${key.configured ? "configured" : "missing"}`}>
                      {key.configured ? "Configured" : "Not configured"}
                    </span>
                  </div>
                  <div className="api-key-actions">
                    {key.configured && (
                      <>
                        <button
                          className="btn btn-small btn-ghost"
                          onClick={() => handleTestApiKey(key.keyName)}
                          disabled={testingKey === key.keyName}
                        >
                          {testingKey === key.keyName ? "Testing..." : "Test"}
                        </button>
                        <button
                          className="btn btn-small btn-ghost"
                          onClick={() => handleDeleteApiKey(key.keyName)}
                        >
                          Remove
                        </button>
                      </>
                    )}
                    <button
                      className="btn btn-small"
                      onClick={() => {
                        setEditingKey(editingKey === key.keyName ? null : key.keyName);
                        setKeyValue("");
                        setKeyError(null);
                      }}
                    >
                      {key.configured ? "Update" : "Configure"}
                    </button>
                  </div>
                </div>
                <p className="api-key-desc">{key.description}</p>

                {testResult && testResult.keyName === key.keyName && (
                  <div className={`test-result ${testResult.valid ? "success" : "error"}`}>
                    {testResult.valid ? "\u2713" : "\u2717"} {testResult.message}
                  </div>
                )}

                {editingKey === key.keyName && (
                  <div className="api-key-form">
                    <input
                      type="password"
                      value={keyValue}
                      onChange={(e) => setKeyValue(e.target.value)}
                      placeholder={key.placeholder}
                      autoFocus
                    />
                    {keyError && <div className="form-error">{keyError}</div>}
                    <div className="form-actions">
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setEditingKey(null);
                          setKeyValue("");
                          setKeyError(null);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        className="btn btn-primary"
                        onClick={() => handleSaveApiKey(key.keyName)}
                        disabled={!keyValue || keySubmitting}
                      >
                        {keySubmitting ? "Saving..." : "Save"}
                      </button>
                    </div>
                  </div>
                )}

                {key.configured && key.updatedAt && (
                  <div className="api-key-meta">
                    Last updated: {new Date(key.updatedAt).toLocaleString()}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* GitHub Section */}
      <section className="settings-section">
        <h2>GitHub Integration</h2>
        <p className="section-desc">
          Connect your GitHub account to clone repositories and create PRs.
        </p>

        {userLoading ? (
          <div className="loading">Checking GitHub connection...</div>
        ) : githubUser ? (
          <div className="github-connected">
            <div className="user-info">
              <img src={githubUser.avatarUrl} alt="" className="user-avatar" />
              <div>
                <div className="user-name">{githubUser.name || githubUser.login}</div>
                <div className="user-login">@{githubUser.login}</div>
              </div>
            </div>
            <button className="btn btn-danger-outline" onClick={handleRemoveToken}>
              Disconnect
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveToken} className="token-form">
            <div className="form-group">
              <label>Personal Access Token</label>
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="ghp_xxxxxxxxxxxx"
                required
              />
              <div className="token-help">
                <p className="form-hint">
                  <strong>Required scope:</strong> <code>repo</code> (Full control of private repositories)
                </p>
                <p className="form-hint">
                  <a 
                    href="https://github.com/settings/tokens/new?scopes=repo&description=Agent-OS" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="token-link"
                  >
                    Create a new token with correct scopes
                  </a>
                </p>
              </div>
            </div>

            {error && <div className="form-error">{error}</div>}
            {success && <div className="form-success">{success}</div>}

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Saving..." : "Save Token"}
            </button>
          </form>
        )}
      </section>

      {/* Docker Section */}
      <section className="settings-section">
        <h2>Docker Sandbox</h2>
        <p className="section-desc">
          Docker is used to run agents in isolated containers.
        </p>

        {dockerLoading ? (
          <div className="loading">Checking Docker status...</div>
        ) : (
          <div className={`docker-status ${dockerStatus?.dockerAvailable ? "available" : "unavailable"}`}>
            <div className="status-icon">
              {dockerStatus?.dockerAvailable ? "\u2713" : "\u2717"}
            </div>
            <div className="status-text">
              <div className="status-title">
                {dockerStatus?.dockerAvailable ? "Docker Available" : "Docker Unavailable"}
              </div>
              <div className="status-message">{dockerStatus?.message}</div>
            </div>
          </div>
        )}
      </section>

      {/* Environment Section */}
      <section className="settings-section">
        <h2>Environment</h2>
        <div className="env-info">
          <div className="env-row">
            <span className="env-label">API URL</span>
            <span className="env-value mono">{window.location.origin}/api</span>
          </div>
          <div className="env-row">
            <span className="env-label">Version</span>
            <span className="env-value mono">0.1.0</span>
          </div>
        </div>
      </section>
    </div>
  );
}

export default Settings;
