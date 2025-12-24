import { useState, useEffect, useCallback } from "react";

export interface RunEvent {
  id: string;
  runId: string;
  type: string;
  agentRole: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export function useEventStream(runId: string | undefined) {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(() => {
    if (!runId) return;

    const eventSource = new EventSource(`/api/runs/${runId}/events`);

    eventSource.onopen = () => {
      setConnected(true);
      setError(null);
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as RunEvent;
        setEvents((prev) => {
          // Avoid duplicates
          if (prev.some((e) => e.id === data.id)) {
            return prev;
          }
          return [...prev, data];
        });
      } catch (err) {
        console.error("Failed to parse event:", err);
      }
    };

    eventSource.onerror = () => {
      setConnected(false);
      setError("Connection lost");
      eventSource.close();
    };

    return () => {
      eventSource.close();
      setConnected(false);
    };
  }, [runId]);

  useEffect(() => {
    const cleanup = connect();
    return cleanup;
  }, [connect]);

  const clearEvents = useCallback(() => {
    setEvents([]);
  }, []);

  return { events, connected, error, clearEvents };
}

