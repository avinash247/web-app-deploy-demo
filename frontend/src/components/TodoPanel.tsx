"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { TaskPriority, type TaskItem } from "@/gen/tasks/v1/tasks_pb";
import type { AuthUser } from "@/lib/authClient";
import { getErrorMessage, isUnauthenticatedError } from "@/lib/errorUtils";
import { createTaskClient, type TaskServiceClient } from "@/lib/grpcClient";
import styles from "./Workspace.module.css";

interface TodoPanelProps {
  user: AuthUser;
  client?: TaskServiceClient;
  onSessionExpired: () => void;
}

const priorityLabel: Record<number, string> = {
  [TaskPriority.LOW]: "Low",
  [TaskPriority.MEDIUM]: "Medium",
  [TaskPriority.HIGH]: "High",
};

export function TodoPanel({ user, client, onSessionExpired }: TodoPanelProps) {
  const grpcClient = useMemo(() => client ?? createTaskClient(), [client]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [dueDate, setDueDate] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority>(TaskPriority.UNSPECIFIED);
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => clearTimeout(handle);
  }, [search]);

  const handleFailure = useCallback(
    (err: unknown, fallback: string) => {
      if (isUnauthenticatedError(err)) {
        onSessionExpired();
        return;
      }
      setError(getErrorMessage(err, fallback));
    },
    [onSessionExpired]
  );

  const refreshTasks = useCallback(async () => {
    try {
      const response = await grpcClient.listTasks({
        includeCompleted,
        search: debouncedSearch,
        priorityFilter,
      });
      setTasks(response.tasks);
    } catch (err) {
      handleFailure(err, "Failed to load tasks");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, grpcClient, handleFailure, includeCompleted, priorityFilter]);

  useEffect(() => {
    let cancelled = false;

    grpcClient
      .listTasks({
        includeCompleted,
        search: debouncedSearch,
        priorityFilter,
      })
      .then((response) => {
        if (!cancelled) {
          setTasks(response.tasks);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          handleFailure(err, "Failed to load tasks");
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
  }, [debouncedSearch, grpcClient, handleFailure, includeCompleted, priorityFilter]);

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
      const dueAtUtc = dueDate ? new Date(`${dueDate}T17:00:00Z`).toISOString() : "";
      await grpcClient.createTask({ title: trimmed, priority, dueAtUtc });
      setTitle("");
      setDueDate("");
      await refreshTasks();
    } catch (err) {
      handleFailure(err, "Failed to create task");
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
      handleFailure(err, "Failed to toggle task");
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await grpcClient.deleteTask({ id });
      await refreshTasks();
    } catch (err) {
      handleFailure(err, "Failed to delete task");
    }
  };

  return (
    <div aria-label="To-Do tasks">
      <form onSubmit={handleCreate} className={styles.formGrid}>
        <div className={styles.row}>
          <input
            type="text"
            aria-label="New task title"
            placeholder="Add a task (e.g., Verify gRPC-Web contract)..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={submitting}
            className={`${styles.input} ${styles.flex1}`}
          />
          <button type="submit" disabled={submitting} className={styles.primaryButton}>
            {submitting ? "Adding..." : "Add Task"}
          </button>
        </div>

        <div className={styles.row}>
          <label className={styles.inlineLabel}>
            Priority
            <select
              aria-label="Task priority"
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value) as TaskPriority)}
              className={styles.inputCompact}
            >
              <option value={TaskPriority.LOW}>Low</option>
              <option value={TaskPriority.MEDIUM}>Medium</option>
              <option value={TaskPriority.HIGH}>High</option>
            </select>
          </label>
          <label className={styles.inlineLabel}>
            Due date
            <input
              type="date"
              aria-label="Due date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={styles.inputCompact}
            />
          </label>
        </div>
      </form>

      <div className={styles.toolbar}>
        <div className={styles.row} style={{ alignItems: "center" }}>
          <input
            type="search"
            aria-label="Search tasks"
            placeholder="Search tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={styles.inputCompact}
          />
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(Number(e.target.value) as TaskPriority)}
            className={styles.inputCompact}
          >
            <option value={TaskPriority.UNSPECIFIED}>All priorities</option>
            <option value={TaskPriority.HIGH}>High</option>
            <option value={TaskPriority.MEDIUM}>Medium</option>
            <option value={TaskPriority.LOW}>Low</option>
          </select>
          <label className={styles.inlineLabel}>
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
            />
            Show completed tasks
          </label>
        </div>
        <span className={styles.muted}>
          {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
        </span>
      </div>

      {error && (
        <div role="alert" className={styles.alert}>
          {error}
        </div>
      )}

      {loading ? (
        <p className={styles.muted}>Loading tasks...</p>
      ) : tasks.length === 0 ? (
        <p className={styles.muted}>No tasks yet. Add one above!</p>
      ) : (
        <ul className={styles.list}>
          {tasks.map((task) => (
            <li key={task.id} className={styles.listItem} style={{ alignItems: "center" }}>
              <label className={styles.inlineLabel} style={{ gap: "0.75rem", fontSize: "1rem" }}>
                <input
                  type="checkbox"
                  checked={task.completed}
                  onChange={() => void handleToggle(task.id)}
                  aria-label={`Toggle ${task.title}`}
                />
                <span className={task.completed ? styles.titleCompleted : styles.titleActive}>
                  {task.title}
                </span>
                <span className={styles.badge}>{priorityLabel[task.priority] ?? "Medium"}</span>
                {task.dueAtUtc && (
                  <span className={styles.muted} style={{ fontSize: "0.75rem" }}>
                    Due {task.dueAtUtc.slice(0, 10)}
                  </span>
                )}
              </label>
              {user.role === "Admin" && (
                <button
                  type="button"
                  onClick={() => void handleDelete(task.id)}
                  aria-label={`Delete ${task.title}`}
                  className={styles.dangerButton}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
