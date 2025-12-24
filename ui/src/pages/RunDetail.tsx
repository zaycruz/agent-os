import { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useApi, apiPost, apiFetch } from "../hooks/useApi";
import { useEventStream } from "../hooks/useEventStream";
import "./RunDetail.css";

interface Run {
  id: string;
  goal: string;
  status: string;
  agentRoles: { name: string; workspaceId: string }[];
  summary: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface PullRequest {
  id: string;
  runId: string;
  agentRole: string;
  repoFullName: string;
  prNumber: number;
  branchName: string;
  title: string;
  status: "open" | "merged" | "closed";
  mergedAt: string | null;
  createdAt: string;
}

function RunDetail() {
  const { runId } = useParams<{ runId: string }>();
  const navigate = useNavigate();
  const { data, loading, refetch } = useApi<Run>(`/runs/${runId}`);
  const { events, connected } = useEventStream(runId);
  const [retrying, setRetrying] = useState(false);
  const [pullRequests, setPullRequests] = useState<PullRequest[]>([]);

  const run = data;

  // Fetch pull requests when run is loaded
  useEffect(() => {
    if (runId) {
      apiFetch<{ pullRequests: PullRequest[] }>(`/runs/${runId}/pull-requests`)
        .then((res) => setPullRequests(res.pullRequests))
        .catch(() => {
          // Ignore errors - PRs may not exist
        });
    }
  }, [runId, run?.status]);

  const handleCancel = async () => {
    if (!confirm("Cancel this run?")) return;
    try {
      await apiPost(`/runs/${runId}/cancel`, {});
      refetch();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to cancel");
    }
  };

  const handleRetry = async () => {
    if (!confirm("Retry this run with the same goal and configuration?")) return;
    setRetrying(true);
    try {
      const newRun = await apiPost<Run>(`/runs/${runId}/retry`, {});
      navigate(`/runs/${newRun.id}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to retry");
      setRetrying(false);
    }
  };

  if (loading) {
    return <div className="loading">Loading run...</div>;
  }

  if (!run) {
    return (
      <div className="not-found">
        <h2>Run not found</h2>
        <Link to="/runs">Back to runs</Link>
      </div>
    );
  }

  return (
    <div className="run-detail">
      <header className="detail-header">
        <div>
          <Link to="/runs" className="back-link">Runs</Link>
          <h1>{run.goal}</h1>
          <div className="run-meta">
            <span className={`status-badge ${run.status}`}>{run.status}</span>
            <span className="meta-divider">|</span>
            <span className="mono">{new Date(run.createdAt).toLocaleString()}</span>
            {run.completedAt && (
              <>
                <span className="meta-divider">|</span>
                <span>Completed: {new Date(run.completedAt).toLocaleString()}</span>
              </>
            )}
          </div>
        </div>
        <div className="header-actions">
          {run.status === "running" && (
            <button className="btn btn-danger" onClick={handleCancel}>
              Cancel Run
            </button>
          )}
          {(run.status === "failed" || run.status === "cancelled") && (
            <button 
              className="btn btn-primary" 
              onClick={handleRetry}
              disabled={retrying}
            >
              {retrying ? "Retrying..." : "Retry Run"}
            </button>
          )}
        </div>
      </header>

      <div className="detail-grid">
        <section className="agents-section">
          <h2>Agents</h2>
          <div className="agents-list">
            {run.agentRoles.map((role) => (
              <div key={role.name} className="agent-card">
                <div className="agent-name">{role.name}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="events-section">
          <div className="events-header">
            <h2>Events</h2>
            <span className={`connection-status ${connected ? "connected" : "disconnected"}`}>
              {connected ? "Live" : "Disconnected"}
            </span>
          </div>
          
          <div className="events-log">
            {events.length === 0 ? (
              <div className="empty-events">Waiting for events...</div>
            ) : (
              events.map((event) => (
                <div key={event.id} className={`event-item event-${event.type}`}>
                  <div className="event-header">
                    <span className="event-type">{event.type}</span>
                    {event.agentRole && (
                      <span className="event-agent">{event.agentRole}</span>
                    )}
                    <span className="event-time mono">
                      {new Date(event.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="event-payload">
                    {formatPayload(event.payload)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {pullRequests.length > 0 && (
        <section className="pull-requests-section">
          <h2>Pull Requests</h2>
          <div className="pr-list">
            {pullRequests.map((pr) => (
              <div key={pr.id} className={`pr-card pr-${pr.status}`}>
                <div className="pr-header">
                  <span className={`pr-status-badge ${pr.status}`}>
                    {pr.status === "merged" ? "Merged" : pr.status === "closed" ? "Closed" : "Open"}
                  </span>
                  <a 
                    href={`https://github.com/${pr.repoFullName}/pull/${pr.prNumber}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pr-link"
                  >
                    #{pr.prNumber}
                  </a>
                </div>
                <div className="pr-title">{pr.title}</div>
                <div className="pr-meta">
                  <span className="pr-agent">{pr.agentRole}</span>
                  <span className="pr-repo">{pr.repoFullName}</span>
                  <span className="pr-branch">{pr.branchName}</span>
                </div>
                {pr.mergedAt && (
                  <div className="pr-merged-at">
                    Merged: {new Date(pr.mergedAt).toLocaleString()}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {run.summary && (
        <section className="summary-section">
          <h2>Summary</h2>
          <div className="summary-content">
            {run.summary}
          </div>
        </section>
      )}
    </div>
  );
}

function formatPayload(payload: Record<string, unknown>): string {
  // Show relevant fields based on payload content
  if (payload.content) return String(payload.content);
  if (payload.result) return String(payload.result);
  if (payload.error) return `Error: ${payload.error}`;
  if (payload.summary) return String(payload.summary);
  if (payload.goal) return String(payload.goal);
  
  // Fallback to JSON
  const str = JSON.stringify(payload, null, 2);
  return str.length > 500 ? str.substring(0, 500) + "..." : str;
}

export default RunDetail;

