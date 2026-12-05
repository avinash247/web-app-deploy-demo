"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { TaskItem } from "@/gen/tasks/v1/tasks_pb";
import {
  getCurrentUser,
  loginWithCredentials,
  logoutSession,
  type AuthUser,
} from "@/lib/authClient";
import { createTaskClient, type TaskServiceClient } from "@/lib/grpcClient";

interface TaskBoardProps {
  client?: TaskServiceClient;
}

export function TaskBoard({ client }: TaskBoardProps) {
  const grpcClient = useMemo(() => client ?? createTaskClient(), [client]);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState("");
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    getCurrentUser()
      .then((session) => {
        if (!cancelled) {
          setUser(session);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to check session");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshTasks = useCallback(async () => {
    if (!user) {
      return;
    }
    try {
      const response = await grpcClient.listTasks({ includeCompleted });
      setTasks(response.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks");
    } finally {
      setLoading(false);
    }
  }, [grpcClient, includeCompleted, user]);

  useEffect(() => {
    if (!user) {
      return;
    }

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
  }, [grpcClient, includeCompleted, user]);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Please enter both username and password.");
      return;
    }

    setSigningIn(true);
    setError(null);
    try {
      const signedIn = await loginWithCredentials(trimmedUser, password);
      setLoading(true);
      setUser(signedIn);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in");
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    try {
      await logoutSession();
      setUser(null);
      setTasks([]);
      setUsername("");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign out");
    }
  };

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

  if (authChecking) {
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
        <p style={{ color: "#cbd5e1", margin: 0 }}>Checking session...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section
        aria-label="Sign in"
        style={{
          background: "#1e293b",
          borderRadius: 12,
          padding: "1.5rem",
          border: "1px solid #334155",
        }}
      >
        <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.25rem" }}>Sign in to Task Board</h2>
        <p style={{ color: "#cbd5e1", margin: "0 0 1rem", fontSize: "0.875rem" }}>
          Protected by HttpOnly cookie authentication and role-based gRPC authorization.
        </p>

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

        <form onSubmit={handleSignIn} style={{ display: "grid", gap: "0.75rem" }}>
          <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.875rem", color: "#e2e8f0" }}>
            Username
            <input
              type="text"
              aria-label="Username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={signingIn}
              style={{
                padding: "0.625rem 0.875rem",
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#f8fafc",
              }}
            />
          </label>
          <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.875rem", color: "#e2e8f0" }}>
            Password
            <input
              type="password"
              aria-label="Password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={signingIn}
              style={{
                padding: "0.625rem 0.875rem",
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#f8fafc",
              }}
            />
          </label>
          <button
            type="submit"
            disabled={signingIn}
            style={{
              padding: "0.625rem 1.25rem",
              borderRadius: 8,
              border: "none",
              background: "#0369a1",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {signingIn ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <p style={{ color: "#cbd5e1", fontSize: "0.8125rem", margin: "1rem 0 0" }}>
          Demo accounts: <code>alice</code> / <code>AlicePass123!</code> (Member) or{" "}
          <code>admin</code> / <code>AdminPass123!</code> (Admin)
        </p>
      </section>
    );
  }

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
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "1rem",
          paddingBottom: "0.75rem",
          borderBottom: "1px solid #334155",
        }}
      >
        <span style={{ color: "#e2e8f0", fontSize: "0.875rem" }}>
          Signed in as <strong>{user.username}</strong> ({user.role})
        </span>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          style={{
            background: "transparent",
            color: "#e2e8f0",
            border: "1px solid #64748b",
            borderRadius: 6,
            padding: "0.375rem 0.75rem",
            cursor: "pointer",
          }}
        >
          Sign Out
        </button>
      </div>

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
            background: "#0369a1",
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
        <span style={{ color: "#cbd5e1", fontSize: "0.875rem" }}>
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
        <p style={{ color: "#cbd5e1" }}>Loading tasks...</p>
      ) : tasks.length === 0 ? (
        <p style={{ color: "#cbd5e1" }}>No tasks yet. Add one above!</p>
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
                    color: task.completed ? "#cbd5e1" : "#f8fafc",
                  }}
                >
                  {task.title}
                </span>
              </label>
              {user.role === "Admin" && (
                <button
                  type="button"
                  onClick={() => void handleDelete(task.id)}
                  aria-label={`Delete ${task.title}`}
                  style={{
                    background: "transparent",
                    color: "#fca5a5",
                    border: "1px solid #991b1b",
                    borderRadius: 6,
                    padding: "0.25rem 0.625rem",
                    cursor: "pointer",
                  }}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
