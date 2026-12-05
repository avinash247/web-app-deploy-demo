"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { TaskItem } from "@/gen/tasks/v1/tasks_pb";
import { createTaskClient, type TaskServiceClient } from "@/lib/grpcClient";

interface TaskBoardProps {
  client?: TaskServiceClient;
}

export function TaskBoard({ client }: TaskBoardProps) {
  const grpcClient = useMemo(() => client ?? createTaskClient(), [client]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState("");
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshTasks = useCallback(async () => {
    try {
      const response = await grpcClient.listTasks({ includeCompleted });
      setTasks(response.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks");
    } finally {
      setLoading(false);
    }
  }, [grpcClient, includeCompleted]);

  useEffect(() => {
    let cancelled = false;

    grpcClient
      .listTasks({ includeCompleted })
      .then((response) => {
        if (!cancelled) {
          setTasks(response.tasks);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load tasks");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [grpcClient, includeCompleted]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Please enter a task title.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await grpcClient.createTask({ title: trimmed });
      setTitle("");
      await refreshTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (id: string) => {
    setError(null);
    try {
      await grpcClient.toggleTask({ id });
      await refreshTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle task");
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await grpcClient.deleteTask({ id });
      await refreshTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task");
    }
  };

  return (
    <section
      aria-label="Task board"
      style={{
        background: "#1e293b",
        borderRadius: 12,
        padding: "1.5rem",
        border: "1px solid #334155",
      }}
    >
      <form
        onSubmit={handleCreate}
        style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem" }}
      >
        <input
          type="text"
          aria-label="New task title"
          placeholder="Add a task (e.g., Verify gRPC-Web contract)..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={submitting}
          style={{
            flex: 1,
            padding: "0.625rem 0.875rem",
            borderRadius: 8,
            border: "1px solid #475569",
            background: "#0f172a",
            color: "#f8fafc",
          }}
        />
        <button
          type="submit"
          disabled={submitting}
          style={{
            padding: "0.625rem 1.25rem",
            borderRadius: 8,
            border: "none",
            background: "#0284c7",
            color: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {submitting ? "Adding..." : "Add Task"}
        </button>
      </form>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", color: "#cbd5e1", fontSize: "0.875rem" }}>
          <input
            type="checkbox"
            checked={includeCompleted}
            onChange={(e) => setIncludeCompleted(e.target.checked)}
          />
          Show completed tasks
        </label>
        <span style={{ color: "#94a3b8", fontSize: "0.875rem" }}>
          {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: "#450a0a",
            color: "#fecaca",
            padding: "0.75rem 1rem",
            borderRadius: 8,
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <p style={{ color: "#94a3b8" }}>Loading tasks...</p>
      ) : tasks.length === 0 ? (
        <p style={{ color: "#94a3b8" }}>No tasks yet. Add one above!</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
          {tasks.map((task) => (
            <li
              key={task.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "0.75rem 1rem",
                background: "#0f172a",
                borderRadius: 8,
                border: "1px solid #334155",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: "0.75rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={task.completed}
                  onChange={() => void handleToggle(task.id)}
                  aria-label={`Toggle ${task.title}`}
                />
                <span
                  style={{
                    textDecoration: task.completed ? "line-through" : "none",
                    color: task.completed ? "#64748b" : "#f8fafc",
                  }}
                >
                  {task.title}
                </span>
              </label>
              <button
                type="button"
                onClick={() => void handleDelete(task.id)}
                aria-label={`Delete ${task.title}`}
                style={{
                  background: "transparent",
                  color: "#f87171",
                  border: "1px solid #7f1d1d",
                  borderRadius: 6,
                  padding: "0.25rem 0.625rem",
                  cursor: "pointer",
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
