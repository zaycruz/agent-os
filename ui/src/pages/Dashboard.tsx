import { useApi } from "../hooks/useApi";
import { Link } from "react-router-dom";
import "./Dashboard.css";

interface Run {
  id: string;
  goal: string;
  status: string;
  createdAt: string;
}

interface Workspace {
  id: string;
  name: string;
  absolutePath: string;
}

function Dashboard() {
  const { data: runsData, loading: runsLoading } = useApi<{ runs: Run[] }>("/runs");
  const { data: workspacesData, loading: workspacesLoading } = useApi<{ workspaces: Workspace[] }>("/workspaces");

  const runs = runsData?.runs || [];
  const workspaces = workspacesData?.workspaces || [];
  const recentRuns = runs.slice(0, 5);

  const runningCount = runs.filter((r) => r.status === "running").length;
  const completedCount = runs.filter((r) => r.status === "completed").length;

  return (
    <div className="dashboard">
      <header className="page-header">
        <h1>Dashboard</h1>
        <p className="page-subtitle">Overview of your agent orchestration</p>
      </header>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{workspaces.length}</div>
          <div className="stat-label">Workspaces</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{runs.length}</div>
          <div className="stat-label">Total Runs</div>
        </div>
        <div className="stat-card running">
          <div className="stat-value">{runningCount}</div>
          <div className="stat-label">Running</div>
        </div>
        <div className="stat-card completed">
          <div className="stat-value">{completedCount}</div>
          <div className="stat-label">Completed</div>
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="dashboard-section">
          <div className="section-header">
            <h2>Recent Runs</h2>
            <Link to="/runs" className="view-all">View all</Link>
          </div>
          
          {runsLoading ? (
            <div className="loading">Loading...</div>
          ) : recentRuns.length === 0 ? (
            <div className="empty-state">
              <p>No runs yet</p>
              <Link to="/runs" className="btn btn-primary">Create your first run</Link>
            </div>
          ) : (
            <div className="runs-list">
              {recentRuns.map((run) => (
                <Link to={`/runs/${run.id}`} key={run.id} className="run-item">
                  <div className="run-info">
                    <span className={`status-badge ${run.status}`}>{run.status}</span>
                    <span className="run-goal">{run.goal}</span>
                  </div>
                  <span className="run-date mono">
                    {new Date(run.createdAt).toLocaleDateString()}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="dashboard-section">
          <div className="section-header">
            <h2>Workspaces</h2>
            <Link to="/workspaces" className="view-all">Manage</Link>
          </div>
          
          {workspacesLoading ? (
            <div className="loading">Loading...</div>
          ) : workspaces.length === 0 ? (
            <div className="empty-state">
              <p>No workspaces configured</p>
              <Link to="/workspaces" className="btn btn-primary">Add workspace</Link>
            </div>
          ) : (
            <div className="workspaces-list">
              {workspaces.slice(0, 5).map((ws) => (
                <div key={ws.id} className="workspace-item">
                  <span className="workspace-name">{ws.name}</span>
                  <span className="workspace-path mono">{ws.absolutePath}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default Dashboard;

