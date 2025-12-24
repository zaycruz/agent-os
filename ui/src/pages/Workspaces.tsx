import { useState } from "react";
import { useApi, apiPost, apiDelete } from "../hooks/useApi";
import "./Workspaces.css";

interface Workspace {
  id: string;
  name: string;
  absolutePath: string;
  createdAt: string;
}

interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  htmlUrl: string;
}

type Tab = "local" | "github" | "create";

function Workspaces() {
  const { data, loading, refetch } = useApi<{ workspaces: Workspace[] }>("/workspaces");
  const { data: reposData, loading: reposLoading, error: reposError } = useApi<{ repos: GitHubRepo[] }>("/github/repos");

  const [activeTab, setActiveTab] = useState<Tab | null>(null);

  // Local path form
  const [name, setName] = useState("");
  const [path, setPath] = useState("");

  // Create new repo form
  const [newRepoName, setNewRepoName] = useState("");
  const [newRepoDesc, setNewRepoDesc] = useState("");
  const [newRepoPrivate, setNewRepoPrivate] = useState(false);
  const [newRepoOnGitHub, setNewRepoOnGitHub] = useState(false);
  const [newRepoTemplate, setNewRepoTemplate] = useState<"empty" | "node" | "python">("empty");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cloning, setCloning] = useState<string | null>(null);
  const [pushing, setPushing] = useState<string | null>(null);
  const [pushSuccess, setPushSuccess] = useState<{ id: string; url: string } | null>(null);

  const workspaces = data?.workspaces || [];
  const repos = reposData?.repos || [];

  const handleAddLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await apiPost("/workspaces", { name, absolutePath: path });
      setName("");
      setPath("");
      setActiveTab(null);
      refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create workspace");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await apiPost("/github/create", {
        name: newRepoName,
        description: newRepoDesc || undefined,
        private: newRepoPrivate,
        createOnGitHub: newRepoOnGitHub,
        template: newRepoTemplate,
      });
      setNewRepoName("");
      setNewRepoDesc("");
      setNewRepoPrivate(false);
      setNewRepoOnGitHub(false);
      setNewRepoTemplate("empty");
      setActiveTab(null);
      refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create repository");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this workspace?")) return;

    try {
      await apiDelete(`/workspaces/${id}`);
      refetch();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  const handleClone = async (repo: GitHubRepo) => {
    setCloning(repo.fullName);
    try {
      await apiPost("/github/clone", { fullName: repo.fullName });
      refetch();
      setActiveTab(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to clone");
    } finally {
      setCloning(null);
    }
  };

  const handlePushToGitHub = async (ws: Workspace) => {
    const isPrivate = confirm("Make the repository private?\n\nClick OK for private, Cancel for public.");
    
    setPushing(ws.id);
    setPushSuccess(null);
    try {
      const result = await apiPost<{ 
        success: boolean; 
        github: { fullName: string; htmlUrl: string; existed: boolean } 
      }>("/github/push", {
        workspaceId: ws.id,
        private: isPrivate,
      });
      
      setPushSuccess({ id: ws.id, url: result.github.htmlUrl });
      
      if (result.github.existed) {
        alert(`Pushed to existing repository: ${result.github.fullName}`);
      } else {
        alert(`Created and pushed to: ${result.github.fullName}`);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to push to GitHub");
    } finally {
      setPushing(null);
    }
  };

  return (
    <div className="workspaces-page">
      <header className="page-header">
        <div>
          <h1>Workspaces</h1>
          <p className="page-subtitle">Manage repositories for agent orchestration</p>
        </div>
        <div className="header-actions">
          <button
            className={`btn ${activeTab === "create" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab(activeTab === "create" ? null : "create")}
          >
            Create New
          </button>
          <button
            className={`btn ${activeTab === "github" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab(activeTab === "github" ? null : "github")}
          >
            From GitHub
          </button>
          <button
            className={`btn ${activeTab === "local" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab(activeTab === "local" ? null : "local")}
          >
            Add Local
          </button>
        </div>
      </header>

      {activeTab === "local" && (
        <div className="add-form-card">
          <h3>Add Local Workspace</h3>
          <form onSubmit={handleAddLocal}>
            <div className="form-group">
              <label>Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="my-project"
                required
              />
            </div>
            <div className="form-group">
              <label>Absolute Path</label>
              <input
                type="text"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/Users/you/projects/my-project"
                required
              />
            </div>
            {error && <div className="form-error">{error}</div>}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setActiveTab(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Adding..." : "Add Workspace"}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === "create" && (
        <div className="add-form-card">
          <h3>Create New Repository</h3>
          <form onSubmit={handleCreateNew}>
            <div className="form-row">
              <div className="form-group flex-1">
                <label>Name</label>
                <input
                  type="text"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  placeholder="my-new-project"
                  pattern="^[a-zA-Z0-9_-]+$"
                  required
                />
              </div>
              <div className="form-group">
                <label>Template</label>
                <select
                  value={newRepoTemplate}
                  onChange={(e) => setNewRepoTemplate(e.target.value as "empty" | "node" | "python")}
                >
                  <option value="empty">Empty</option>
                  <option value="node">Node.js</option>
                  <option value="python">Python</option>
                </select>
              </div>
            </div>
            <div className="form-group">
              <label>Description (optional)</label>
              <input
                type="text"
                value={newRepoDesc}
                onChange={(e) => setNewRepoDesc(e.target.value)}
                placeholder="A brief description of the project"
              />
            </div>
            <div className="form-row checkbox-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={newRepoOnGitHub}
                  onChange={(e) => setNewRepoOnGitHub(e.target.checked)}
                />
                <span>Also create on GitHub</span>
              </label>
              {newRepoOnGitHub && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={newRepoPrivate}
                    onChange={(e) => setNewRepoPrivate(e.target.checked)}
                  />
                  <span>Private repository</span>
                </label>
              )}
            </div>
            {error && <div className="form-error">{error}</div>}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setActiveTab(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Creating..." : "Create Repository"}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === "github" && (
        <div className="github-section">
          <h3>Clone from GitHub</h3>
          {reposError ? (
            <div className="github-error">
              <p>Could not load GitHub repos. Make sure you have configured a GitHub token in Settings.</p>
            </div>
          ) : reposLoading ? (
            <div className="loading">Loading repositories...</div>
          ) : repos.length === 0 ? (
            <div className="empty-state">No repositories found</div>
          ) : (
            <div className="repos-list">
              {repos.map((repo) => (
                <div key={repo.id} className="repo-item">
                  <div className="repo-info">
                    <span className="repo-name">{repo.fullName}</span>
                    {repo.private && <span className="private-badge">Private</span>}
                    {repo.description && <p className="repo-desc">{repo.description}</p>}
                  </div>
                  <button
                    className="btn btn-small"
                    onClick={() => handleClone(repo)}
                    disabled={cloning === repo.fullName}
                  >
                    {cloning === repo.fullName ? "Cloning..." : "Clone"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="loading">Loading workspaces...</div>
      ) : workspaces.length === 0 && !activeTab ? (
        <div className="empty-state-large">
          <p>No workspaces configured yet</p>
          <p className="text-muted">Create a new project, clone from GitHub, or add a local path</p>
        </div>
      ) : (
        <div className="workspaces-grid">
          {workspaces.map((ws) => (
            <div key={ws.id} className="workspace-card">
              <div className="workspace-header">
                <h3>{ws.name}</h3>
                <button className="btn-icon" onClick={() => handleDelete(ws.id)} title="Delete">
                  &#10005;
                </button>
              </div>
              <div className="workspace-path mono">{ws.absolutePath}</div>
              <div className="workspace-footer">
                <div className="workspace-meta">
                  Created {new Date(ws.createdAt).toLocaleDateString()}
                </div>
                <div className="workspace-actions">
                  {pushSuccess?.id === ws.id ? (
                    <a 
                      href={pushSuccess.url} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="btn btn-small btn-success"
                    >
                      View on GitHub
                    </a>
                  ) : (
                    <button
                      className="btn btn-small btn-secondary"
                      onClick={() => handlePushToGitHub(ws)}
                      disabled={pushing === ws.id}
                      title="Push to GitHub"
                    >
                      {pushing === ws.id ? "Pushing..." : "Push to GitHub"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default Workspaces;
