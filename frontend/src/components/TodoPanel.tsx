"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import { TaskPriority, type TaskItem } from "@/gen/tasks/v1/tasks_pb";
import type { AuthUser } from "@/lib/authClient";
import { getErrorMessage, isUnauthenticatedError } from "@/lib/errorUtils";
import { createTaskClient, type TaskServiceClient } from "@/lib/grpcClient";
import type { WorkspaceTaskStats } from "./TaskBoard";
import { EyeIcon, PlusIcon, TaskIcon, TrashIcon } from "./Icons";
import styles from "./Workspace.module.css";

export interface TodoPanelHandle {
  openView: (task: TaskItem) => void;
}

interface TodoPanelProps {
  ref?: Ref<TodoPanelHandle>;
  user: AuthUser;
  client?: TaskServiceClient;
  searchQuery?: string;
  refreshNonce?: number;
  suppressRender?: boolean;
  onSessionExpired: () => void;
  onStatsChange?: (stats: WorkspaceTaskStats) => void;
  onTasksChange?: (tasks: TaskItem[]) => void;
  onSwitchToSchedule?: () => void;
}

type TaskViewMode = "list" | "create" | "view";
type StatusFilter = "all" | "active" | "due-soon";

const priorityLabel: Record<number, string> = {
  [TaskPriority.LOW]: "Low",
  [TaskPriority.MEDIUM]: "Medium",
  [TaskPriority.HIGH]: "High",
};

const priorityBadgeClass: Record<number, string> = {
  [TaskPriority.HIGH]: styles.badgeHigh,
  [TaskPriority.MEDIUM]: styles.badgeMedium,
  [TaskPriority.LOW]: styles.badgeLow,
};

const CATEGORY_CARDS = [
  { priority: TaskPriority.HIGH, label: "High Focus", cardClass: styles.categoryHigh },
  { priority: TaskPriority.MEDIUM, label: "Medium Flow", cardClass: styles.categoryMedium },
  { priority: TaskPriority.LOW, label: "Low Backlog", cardClass: styles.categoryLow },
];

function addDaysIsoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isDueSoonOrOverdue(dueAtUtc: string, nowMs: number): boolean {
  if (!dueAtUtc) {
    return false;
  }
  const dueMs = new Date(dueAtUtc).getTime();
  if (Number.isNaN(dueMs)) {
    return false;
  }
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  return dueMs <= nowMs + threeDaysMs;
}

export function TodoPanel({
  ref,
  user,
  client,
  searchQuery = "",
  refreshNonce = 0,
  suppressRender = false,
  onSessionExpired,
  onStatsChange,
  onTasksChange,
  onSwitchToSchedule,
}: TodoPanelProps) {
  const grpcClient = useMemo(() => client ?? createTaskClient(), [client]);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<TaskViewMode>("list");
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [unfilteredSnapshot, setUnfilteredSnapshot] = useState<TaskItem[]>([]);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [dueDate, setDueDate] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority>(TaskPriority.UNSPECIFIED);
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs] = useState<number>(() => Date.now());

  useImperativeHandle(ref, () => ({
    openView: (task: TaskItem) => {
      setError(null);
      setSelectedTask(task);
      setMode("view");
    },
  }));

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

  const applyListResult = useCallback(
    (loaded: TaskItem[], isUnfiltered: boolean) => {
      setTasks(loaded);
      onTasksChange?.(loaded);
      setSelectedTask((prev) => (prev ? loaded.find((item) => item.id === prev.id) ?? prev : null));
      if (isUnfiltered) {
        setUnfilteredSnapshot(loaded);
        onStatsChange?.({
          total: loaded.length,
          completed: loaded.filter((t) => t.completed).length,
        });
      }
    },
    [onStatsChange, onTasksChange]
  );

  const trimmedSearch = searchQuery.trim();

  const refreshTasks = useCallback(async () => {
    const isUnfiltered =
      includeCompleted && !trimmedSearch && priorityFilter === TaskPriority.UNSPECIFIED;
    try {
      const response = await grpcClient.listTasks({
        includeCompleted,
        search: trimmedSearch,
        priorityFilter,
      });
      applyListResult(response.tasks, isUnfiltered);
    } catch (err) {
      handleFailure(err, "Failed to load tasks");
    } finally {
      setLoading(false);
    }
  }, [applyListResult, grpcClient, handleFailure, includeCompleted, priorityFilter, trimmedSearch]);

  useEffect(() => {
    let cancelled = false;
    const isUnfiltered =
      includeCompleted && !trimmedSearch && priorityFilter === TaskPriority.UNSPECIFIED;

    grpcClient
      .listTasks({
        includeCompleted,
        search: trimmedSearch,
        priorityFilter,
      })
      .then((response) => {
        if (!cancelled) {
          applyListResult(response.tasks, isUnfiltered);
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
  }, [applyListResult, grpcClient, handleFailure, includeCompleted, priorityFilter, refreshNonce, trimmedSearch]);

  const openCreateMode = (presetPriority: TaskPriority = TaskPriority.MEDIUM) => {
    setError(null);
    setFeedback(null);
    setPriority(presetPriority);
    setTitle("");
    setDueDate("");
    setMode("create");
    setTimeout(() => titleInputRef.current?.focus(), 0);
  };

  const openViewMode = (task: TaskItem) => {
    setError(null);
    setSelectedTask(task);
    setMode("view");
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
    setFeedback(null);
    try {
      const dueAtUtc = dueDate ? new Date(`${dueDate}T17:00:00Z`).toISOString() : "";
      await grpcClient.createTask({ title: trimmed, priority, dueAtUtc });
      setTitle("");
      setDueDate("");
      setMode("list");
      setFeedback("Task added.");
      await refreshTasks();
    } catch (err) {
      handleFailure(err, "Failed to create task");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (id: string) => {
    setError(null);
    setFeedback(null);
    try {
      await grpcClient.toggleTask({ id });
      await refreshTasks();
    } catch (err) {
      handleFailure(err, "Failed to toggle task");
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setFeedback(null);
    try {
      await grpcClient.deleteTask({ id });
      if (selectedTask?.id === id) {
        setSelectedTask(null);
        setMode("list");
      }
      setFeedback("Task deleted.");
      await refreshTasks();
    } catch (err) {
      handleFailure(err, "Failed to delete task");
    }
  };

  const handleCategoryToggle = (targetPriority: TaskPriority) => {
    setPriorityFilter((prev) =>
      prev === targetPriority ? TaskPriority.UNSPECIFIED : targetPriority
    );
  };

  const handleStatusChip = (next: StatusFilter) => {
    setStatusFilter(next);
    setIncludeCompleted(next !== "active");
  };

  const clearAllFilters = () => {
    setPriorityFilter(TaskPriority.UNSPECIFIED);
    setIncludeCompleted(true);
    setStatusFilter("all");
  };

  const visibleTasks =
    statusFilter === "due-soon"
      ? tasks.filter((t) => !t.completed && isDueSoonOrOverdue(t.dueAtUtc, nowMs))
      : tasks;

  const statsSource =
    includeCompleted && !trimmedSearch && priorityFilter === TaskPriority.UNSPECIFIED
      ? tasks
      : unfilteredSnapshot.length > 0
        ? unfilteredSnapshot
        : tasks;

  const hasActiveFilters =
    Boolean(trimmedSearch) ||
    priorityFilter !== TaskPriority.UNSPECIFIED ||
    !includeCompleted ||
    statusFilter !== "all";

  if (suppressRender) {
    return null;
  }

  if (mode === "create") {
    return (
      <div aria-label="Create task">
        <div className={styles.sectionHeader}>
          <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
            <TaskIcon className={styles.iconTask} width={18} height={18} />
            <h3 className={styles.sectionTitle}>Create New Task</h3>
          </div>
          <button type="button" onClick={() => setMode("list")} className={styles.secondaryButton}>
            ← Back to tasks
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.alert}>
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className={`${styles.surfacePanel} ${styles.formGrid}`}>
          <label className={styles.label}>
            Task title
            <input
              ref={titleInputRef}
              type="text"
              aria-label="New task title"
              placeholder="Add a task (e.g., Verify gRPC-Web contract)..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              className={styles.input}
            />
          </label>

          <div className={styles.twoCol}>
            <label className={styles.label}>
              Priority
              <select
                aria-label="Task priority"
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) as TaskPriority)}
                className={styles.input}
              >
                <option value={TaskPriority.LOW}>Low</option>
                <option value={TaskPriority.MEDIUM}>Medium</option>
                <option value={TaskPriority.HIGH}>High</option>
              </select>
            </label>
            <label className={styles.label}>
              Due date
              <input
                type="date"
                aria-label="Due date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={styles.input}
              />
            </label>
          </div>

          <div className={styles.row} style={{ alignItems: "center" }}>
            <span className={styles.muted} style={{ fontSize: "0.78rem" }}>
              Quick due date:
            </span>
            <button type="button" onClick={() => setDueDate(addDaysIsoDate(0))} className={styles.chip}>
              Today
            </button>
            <button type="button" onClick={() => setDueDate(addDaysIsoDate(1))} className={styles.chip}>
              Tomorrow
            </button>
            <button type="button" onClick={() => setDueDate(addDaysIsoDate(7))} className={styles.chip}>
              +7 days
            </button>
          </div>

          <div className={styles.row} style={{ justifyContent: "flex-end" }}>
            <button type="button" onClick={() => setMode("list")} className={styles.secondaryButton}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={styles.primaryButton}>
              {submitting ? "Adding..." : "Add Task"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (mode === "view" && selectedTask) {
    return (
      <div aria-label="Task details">
        <div className={styles.sectionHeader}>
          <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
            <TaskIcon className={styles.iconTask} width={18} height={18} />
            <h3 className={styles.sectionTitle}>Task Details</h3>
          </div>
          <button type="button" onClick={() => setMode("list")} className={styles.secondaryButton}>
            ← Back to tasks
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.alert}>
            {error}
          </div>
        )}

        <div className={styles.viewCard}>
          <div className={styles.row} style={{ alignItems: "center", justifyContent: "space-between" }}>
            <strong style={{ fontSize: "1.125rem", color: "#f8fafc" }}>{selectedTask.title}</strong>
            <span className={`${styles.badge} ${priorityBadgeClass[selectedTask.priority] ?? styles.badgeMedium}`}>
              {priorityLabel[selectedTask.priority] ?? "Medium"}
            </span>
          </div>

          <div className={styles.detailGrid}>
            <div>
              <span className={styles.detailLabel}>Status</span>
              <span className={styles.detailValue}>{selectedTask.completed ? "Completed" : "In Progress"}</span>
            </div>
            <div>
              <span className={styles.detailLabel}>Due date</span>
              <span className={styles.detailValue}>
                {selectedTask.dueAtUtc ? `Due ${selectedTask.dueAtUtc.slice(0, 10)}` : "No due date"}
              </span>
            </div>
            <div>
              <span className={styles.detailLabel}>Created</span>
              <span className={styles.detailValue}>
                {selectedTask.createdAtUtc ? new Date(selectedTask.createdAtUtc).toLocaleString() : "—"}
              </span>
            </div>
          </div>

          <div className={styles.row} style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => void handleToggle(selectedTask.id)}
              className={styles.primaryButton}
            >
              {selectedTask.completed ? "Mark Active" : "Mark Completed"}
            </button>
            {user.role === "Admin" && (
              <button
                type="button"
                onClick={() => void handleDelete(selectedTask.id)}
                className={styles.dangerButton}
              >
                Delete Task
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div aria-label="To-Do tasks">
      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <TaskIcon className={styles.iconTask} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Focus Categories</h3>
        </div>
        <div className={styles.row} style={{ alignItems: "center" }}>
          {onSwitchToSchedule && (
            <button type="button" onClick={onSwitchToSchedule} className={styles.linkButton}>
              View in schedule →
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateMode(TaskPriority.MEDIUM)}
            className={`${styles.primaryButton} ${styles.inlineIconButton}`}
          >
            <PlusIcon />
            <span>New Task</span>
          </button>
        </div>
      </div>

      <div className={styles.categoryGrid} aria-label="Priority categories">
        {CATEGORY_CARDS.map((cat) => {
          const matching = statsSource.filter((t) => t.priority === cat.priority);
          const doneCount = matching.filter((t) => t.completed).length;
          const pct = matching.length > 0 ? Math.round((doneCount / matching.length) * 100) : 0;
          const isActive = priorityFilter === cat.priority;

          return (
            <div
              key={cat.priority}
              className={`${styles.categoryCard} ${cat.cardClass} ${isActive ? styles.categoryCardActive : ""}`}
            >
              <button
                type="button"
                aria-pressed={isActive}
                onClick={() => handleCategoryToggle(cat.priority)}
                className={styles.categoryButton}
              >
                <span className={styles.categoryName}>{cat.label}</span>
                <span className={styles.categoryMeta}>
                  {matching.length} {matching.length === 1 ? "task" : "tasks"} · {pct}% done
                </span>
              </button>
              <button
                type="button"
                aria-label={`Quick add ${cat.label} task`}
                onClick={() => openCreateMode(cat.priority)}
                className={styles.categoryPlusButton}
              >
                +
              </button>
            </div>
          );
        })}
      </div>

      <div className={styles.chipGroup} aria-label="Quick status filters">
        <button
          type="button"
          aria-pressed={statusFilter === "all" && includeCompleted}
          onClick={() => handleStatusChip("all")}
          className={`${styles.chip} ${statusFilter === "all" && includeCompleted ? styles.chipActive : ""}`}
        >
          All
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === "active" || !includeCompleted}
          onClick={() => handleStatusChip("active")}
          className={`${styles.chip} ${statusFilter === "active" || !includeCompleted ? styles.chipActive : ""}`}
        >
          Active only
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === "due-soon"}
          onClick={() => handleStatusChip("due-soon")}
          className={`${styles.chip} ${statusFilter === "due-soon" ? styles.chipActive : ""}`}
        >
          Due soon
        </button>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.row} style={{ alignItems: "center" }}>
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
              onChange={(e) => {
                const checked = e.target.checked;
                setIncludeCompleted(checked);
                if (statusFilter === "active" && checked) {
                  setStatusFilter("all");
                }
              }}
            />
            Show completed tasks
          </label>
        </div>
        <span className={styles.muted}>
          {visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}
        </span>
      </div>

      {feedback && (
        <div role="status" className={styles.toast}>
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className={styles.secondaryButton}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className={styles.alert}>
          {error}
        </div>
      )}

      {loading ? (
        <p className={styles.muted}>Loading tasks...</p>
      ) : visibleTasks.length === 0 ? (
        hasActiveFilters ? (
          <div className={styles.emptyState}>
            <p className={styles.muted} style={{ margin: 0 }}>
              No tasks match the current filters.
            </p>
            <button type="button" onClick={clearAllFilters} className={styles.secondaryButton}>
              Reset filters
            </button>
          </div>
        ) : (
          <p className={styles.muted}>No tasks yet. Use New Task above to add one!</p>
        )
      ) : (
        <ul className={styles.list}>
          {visibleTasks.map((task) => {
            const overdue =
              !task.completed &&
              Boolean(task.dueAtUtc) &&
              new Date(task.dueAtUtc).getTime() < nowMs;
            return (
              <li key={task.id} className={styles.listItem}>
                <div className={styles.itemMain}>
                  <input
                    type="checkbox"
                    checked={task.completed}
                    onChange={() => void handleToggle(task.id)}
                    aria-label={`Toggle ${task.title}`}
                    style={{ marginTop: "0.2rem" }}
                  />
                  <div className={styles.itemContent}>
                    <div className={styles.itemTitleRow}>
                      <TaskIcon className={styles.iconTask} width={15} height={15} />
                      <span className={task.completed ? styles.titleCompleted : styles.titleActive}>
                        {task.title}
                      </span>
                    </div>
                    <div className={styles.itemMetaRow}>
                      <span className={`${styles.badge} ${priorityBadgeClass[task.priority] ?? styles.badgeMedium}`}>
                        {priorityLabel[task.priority] ?? "Medium"}
                      </span>
                      {task.dueAtUtc && (
                        <span className={`${styles.badge} ${overdue ? styles.badgeOverdue : styles.badgeNeutral}`}>
                          Due {task.dueAtUtc.slice(0, 10)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className={styles.row} style={{ gap: "0.45rem" }}>
                  <button
                    type="button"
                    onClick={() => openViewMode(task)}
                    aria-label={`View task ${task.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <EyeIcon />
                    <span>View</span>
                  </button>
                  {user.role === "Admin" && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(task.id)}
                      aria-label={`Delete ${task.title}`}
                      className={`${styles.dangerButton} ${styles.inlineIconButton}`}
                    >
                      <TrashIcon />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
