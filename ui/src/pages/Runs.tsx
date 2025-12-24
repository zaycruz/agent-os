import { useState, useRef, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApi, apiPost } from "../hooks/useApi";
import "./Runs.css";

interface Run {
  id: string;
  goal: string;
  status: string;
  agentRoles: { name: string; workspaceId: string }[];
  summary: string | null;
  createdAt: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface WorkspacePlan {
  id: string;
  name: string;
  agentRole: string;
  tasks: string[];
}

interface AgentPlan {
  workspaces: WorkspacePlan[];
  summary: string;
  ready: boolean;
}

function Runs() {
  const navigate = useNavigate();
  const { data: runsData, loading, refetch } = useApi<{ runs: Run[] }>("/runs");
  const { data: contextData } = useApi<{ workspaces: { id: string; name: string }[] }>("/planning/context");

  const [showChat, setShowChat] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<AgentPlan | null>(null);
  const [creatingRun, setCreatingRun] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const runs = runsData?.runs || [];
  const workspaces = contextData?.workspaces || [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || sending) return;

    const userMessage: ChatMessage = { role: "user", content: input.trim() };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setInput("");
    setSending(true);

    try {
      const response = await apiPost<{ message: string; plan?: AgentPlan }>(
        "/planning/chat",
        { messages: newMessages }
      );

      setMessages([
        ...newMessages,
        { role: "assistant", content: response.message },
      ]);

      if (response.plan) {
        setCurrentPlan(response.plan);
      }
    } catch (err) {
      setMessages([
        ...newMessages,
        {
          role: "assistant",
          content: "Sorry, I encountered an error. Please try again.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleApprove = async () => {
    if (!currentPlan) return;

    setCreatingRun(true);
    try {
      const run = await apiPost<Run>("/runs", {
        goal: currentPlan.summary,
        workspaceIds: currentPlan.workspaces.map((ws) => ws.id),
        agentRoles: currentPlan.workspaces.map((ws) => ({
          name: ws.agentRole,
          workspaceId: ws.id,
          description: ws.tasks.join("; "),
        })),
      });

      refetch();
      navigate(`/runs/${run.id}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create run");
    } finally {
      setCreatingRun(false);
    }
  };

  const handleNewPlan = () => {
    setMessages([]);
    setCurrentPlan(null);
    setShowChat(true);
  };

  const handleCancel = () => {
    setShowChat(false);
    setMessages([]);
    setCurrentPlan(null);
  };

  return (
    <div className="runs-page">
      <header className="page-header">
        <div>
          <h1>Runs</h1>
          <p className="page-subtitle">Agent orchestration runs</p>
        </div>
        <button className="btn btn-primary" onClick={handleNewPlan}>
          New Run
        </button>
      </header>

      {showChat && (
        <div className="planning-chat">
          <div className="chat-header">
            <h3>Plan Your Run</h3>
            <button className="btn-icon" onClick={handleCancel} title="Close">
              &#10005;
            </button>
          </div>

          <div className="chat-messages">
            {messages.length === 0 && (
              <div className="chat-welcome">
                <p>Tell me what you want to accomplish.</p>
                <p className="text-muted">
                  I'll help you create a plan and assign agents to your{" "}
                  {workspaces.length} workspace{workspaces.length !== 1 ? "s" : ""}.
                </p>
              </div>
            )}

            {messages.map((msg, idx) => (
              <div key={idx} className={`chat-message ${msg.role}`}>
                <div className="message-content">
                  {msg.content.split("\n").map((line, i) => (
                    <p key={i}>{line || <br />}</p>
                  ))}
                </div>
              </div>
            ))}

            {sending && (
              <div className="chat-message assistant">
                <div className="message-content typing">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {currentPlan && currentPlan.ready && (
            <div className="plan-card">
              <div className="plan-header">
                <h4>Proposed Plan</h4>
                <span className="plan-status">Ready to execute</span>
              </div>
              <p className="plan-summary">{currentPlan.summary}</p>
              <div className="plan-agents">
                {currentPlan.workspaces.map((ws) => (
                  <div key={ws.id} className="plan-agent">
                    <div className="agent-header">
                      <span className="agent-role">{ws.agentRole}</span>
                      <span className="agent-workspace">{ws.name}</span>
                    </div>
                    <ul className="agent-tasks">
                      {ws.tasks.map((task, i) => (
                        <li key={i}>{task}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="plan-actions">
                <button
                  className="btn btn-primary"
                  onClick={handleApprove}
                  disabled={creatingRun}
                >
                  {creatingRun ? "Starting..." : "Approve & Start"}
                </button>
                <button className="btn btn-ghost" onClick={() => setCurrentPlan(null)}>
                  Modify
                </button>
              </div>
            </div>
          )}

          <div className="chat-input-area">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                messages.length === 0
                  ? "Describe what you want to accomplish..."
                  : "Type your response..."
              }
              rows={2}
              disabled={sending}
            />
            <button
              className="btn btn-primary send-btn"
              onClick={handleSend}
              disabled={!input.trim() || sending}
            >
              Send
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="loading">Loading runs...</div>
      ) : runs.length === 0 && !showChat ? (
        <div className="empty-state-large">
          <p>No runs yet</p>
          <p className="text-muted">
            Click "New Run" to start a planning conversation
          </p>
        </div>
      ) : (
        !showChat && (
          <div className="runs-table">
            <div className="table-header">
              <span>Status</span>
              <span>Goal</span>
              <span>Agents</span>
              <span>Created</span>
            </div>
            {runs.map((run) => (
              <Link to={`/runs/${run.id}`} key={run.id} className="table-row">
                <span className={`status-badge ${run.status}`}>{run.status}</span>
                <span className="run-goal">{run.goal}</span>
                <span className="run-agents">
                  {run.agentRoles.map((r) => r.name).join(", ")}
                </span>
                <span className="run-date mono">
                  {new Date(run.createdAt).toLocaleString()}
                </span>
              </Link>
            ))}
          </div>
        )
      )}
    </div>
  );
}

export default Runs;
