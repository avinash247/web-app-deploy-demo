"use client";

import { useState, type FormEvent } from "react";
import { TaskPriority, type TaskItem } from "@/gen/tasks/v1/tasks_pb";
import { ArchiveIcon, EyeIcon, HistoryIcon, PlusIcon, RestoreIcon, TaskIcon, TrashIcon } from "./Icons";
import styles from "./Workspace.module.css";

export type TaskStatusFilter = "all" | "active" | "due-soon";
export type TaskSortBy = "newest" | "priority" | "due";

export const taskPriorityLabel: Record<number, string> = {
  [TaskPriority.LOW]: "Low",
  [TaskPriority.MEDIUM]: "Medium",
  [TaskPriority.HIGH]: "High",
};

export const taskPriorityBadgeClass: Record<number, string> = {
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

export function isDueSoonOrOverdue(dueAtUtc: string, nowMs: number): boolean {
  if (!dueAtUtc) {
    return false;
  }
  const dueMs = new Date(dueAtUtc).getTime();
  if (Number.isNaN(dueMs)) {
    return false;
  }
  return dueMs <= nowMs + 3 * 24 * 60 * 60 * 1000;
}

interface TodoPanelProps {
  tasks: TaskItem[];
  statsSource: TaskItem[];
  loading: boolean;
  error: string | null;
  feedback: string | null;
  userRole: string;
  hasSearchQuery: boolean;
  priorityFilter: TaskPriority;
  includeCompleted: boolean;
  statusFilter: TaskStatusFilter;
  onPriorityFilterChange: (next: TaskPriority) => void;
  onIncludeCompletedChange: (next: boolean) => void;
  onStatusFilterChange: (next: TaskStatusFilter) => void;
  onClearFilters: () => void;
  onDismissFeedback: () => void;
  onOpenCreate: (presetPriority?: TaskPriority) => void;
  onOpenView: (task: TaskItem) => void;
  onToggleTask: (id: string) => void;
  onArchiveTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onOpenArchive: () => void;
  onSwitchToSchedule: () => void;
}

export function TodoPanel({
  tasks,
  statsSource,
  loading,
  error,
  feedback,
  userRole,
  hasSearchQuery,
  priorityFilter,
  includeCompleted,
  statusFilter,
  onPriorityFilterChange,
  onIncludeCompletedChange,
  onStatusFilterChange,
  onClearFilters,
  onDismissFeedback,
  onOpenCreate,
  onOpenView,
  onToggleTask,
  onArchiveTask,
  onDeleteTask,
  onOpenArchive,
  onSwitchToSchedule,
}: TodoPanelProps) {
  const [nowMs] = useState<number>(() => Date.now());
  const [sortBy, setSortBy] = useState<TaskSortBy>("newest");

  const filteredTasks =
    statusFilter === "due-soon"
      ? tasks.filter((t) => !t.completed && isDueSoonOrOverdue(t.dueAtUtc, nowMs))
      : tasks;

  const visibleTasks = [...filteredTasks].sort((a, b) => {
    if (sortBy === "priority") {
      return (b.priority || 0) - (a.priority || 0);
    }
    if (sortBy === "due") {
      const aDue = a.dueAtUtc ? new Date(a.dueAtUtc).getTime() : Number.POSITIVE_INFINITY;
      const bDue = b.dueAtUtc ? new Date(b.dueAtUtc).getTime() : Number.POSITIVE_INFINITY;
      return aDue - bDue;
    }
    return 0;
  });

  const activeCount = statsSource.filter((t) => !t.completed).length;
  const completedCount = statsSource.length - activeCount;

  const hasActiveFilters =
    hasSearchQuery ||
    priorityFilter !== TaskPriority.UNSPECIFIED ||
    !includeCompleted ||
    statusFilter !== "all";

  return (
    <div aria-label="To-Do tasks">
      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <TaskIcon className={styles.iconTask} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Tasks</h3>
          <span className={styles.muted} style={{ fontSize: "0.78rem" }}>
            ({activeCount} active · {completedCount} done)
          </span>
        </div>
        <div className={styles.row} style={{ alignItems: "center" }}>
          <button
            type="button"
            onClick={onOpenArchive}
            className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
          >
            <HistoryIcon />
            <span>History (2 mo)</span>
          </button>
          <button type="button" onClick={onSwitchToSchedule} className={styles.linkButton}>
            View in schedule →
          </button>
          <button
            type="button"
            onClick={() => onOpenCreate()}
            className={`${styles.primaryButton} ${styles.inlineIconButton}`}
          >
            <PlusIcon />
            <span>New Task</span>
          </button>
        </div>
      </div>

      <div className={styles.chipGroup} aria-label="Priority categories">
        {CATEGORY_CARDS.map((cat) => {
          const matching = statsSource.filter((t) => t.priority === cat.priority);
          const isActive = priorityFilter === cat.priority;

          return (
            <button
              key={cat.priority}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                onPriorityFilterChange(
                  isActive ? TaskPriority.UNSPECIFIED : cat.priority
                )
              }
              className={`${styles.chip} ${isActive ? styles.chipActive : ""}`}
            >
              {cat.label} ({matching.length})
            </button>
          );
        })}
      </div>

      <div className={styles.toolbar}>
        <div className={styles.chipGroup} aria-label="Quick status filters" style={{ marginBottom: 0 }}>
          <button
            type="button"
            aria-pressed={statusFilter === "all" && includeCompleted}
            onClick={() => {
              onStatusFilterChange("all");
              onIncludeCompletedChange(true);
            }}
            className={`${styles.chip} ${statusFilter === "all" && includeCompleted ? styles.chipActive : ""}`}
          >
            All
          </button>
          <button
            type="button"
            aria-pressed={statusFilter === "active" || !includeCompleted}
            onClick={() => {
              onStatusFilterChange("active");
              onIncludeCompletedChange(false);
            }}
            className={`${styles.chip} ${statusFilter === "active" || !includeCompleted ? styles.chipActive : ""}`}
          >
            Active only
          </button>
          <button
            type="button"
            aria-pressed={statusFilter === "due-soon"}
            onClick={() => {
              onStatusFilterChange("due-soon");
              onIncludeCompletedChange(true);
            }}
            className={`${styles.chip} ${statusFilter === "due-soon" ? styles.chipActive : ""}`}
          >
            Due soon
          </button>
        </div>

        <div className={styles.row} style={{ alignItems: "center" }}>
          <select
            aria-label="Sort tasks"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TaskSortBy)}
            className={styles.inputCompact}
          >
            <option value="newest">Sort: Newest</option>
            <option value="priority">Sort: High priority</option>
            <option value="due">Sort: Due date</option>
          </select>
          <span className={styles.muted}>
            {visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}
          </span>
        </div>
      </div>

      {feedback && (
        <div role="status" className={styles.toast}>
          <span>{feedback}</span>
          <button
            type="button"
            onClick={onDismissFeedback}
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
            <button type="button" onClick={onClearFilters} className={styles.secondaryButton}>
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
                    onChange={() => onToggleTask(task.id)}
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
                      <span className={`${styles.badge} ${taskPriorityBadgeClass[task.priority] ?? styles.badgeMedium}`}>
                        {taskPriorityLabel[task.priority] ?? "Medium"}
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
                    onClick={() => onOpenView(task)}
                    aria-label={`View task ${task.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <EyeIcon />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onArchiveTask(task.id)}
                    aria-label={`Archive ${task.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <ArchiveIcon />
                    <span>Archive</span>
                  </button>
                  {userRole === "Admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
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

interface TaskCreateFormProps {
  initialPriority: TaskPriority;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: { title: string; priority: TaskPriority; dueAtUtc: string }) => Promise<void>;
  onCancel: () => void;
}

export function TaskCreateForm({
  initialPriority,
  submitting,
  error,
  onSubmit,
  onCancel,
}: TaskCreateFormProps) {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(initialPriority);
  const [dueDate, setDueDate] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Please enter a task title.");
      return;
    }
    setLocalError(null);
    const dueAtUtc = dueDate ? new Date(`${dueDate}T17:00:00Z`).toISOString() : "";
    await onSubmit({ title: trimmed, priority, dueAtUtc });
  };

  const activeError = localError ?? error;

  return (
    <form onSubmit={handleSubmit} className={styles.formGrid}>
      {activeError && (
        <div role="alert" className={styles.alert} style={{ marginBottom: 0 }}>
          {activeError}
        </div>
      )}

      <label className={styles.label}>
        Task title
        <input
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

      <div className={styles.row} style={{ justifyContent: "flex-end", marginTop: "0.5rem" }}>
        <button type="button" onClick={onCancel} className={styles.secondaryButton}>
          Cancel
        </button>
        <button type="submit" disabled={submitting} className={styles.primaryButton}>
          {submitting ? "Adding..." : "Add Task"}
        </button>
      </div>
    </form>
  );
}

interface TaskDetailViewProps {
  task: TaskItem;
  userRole: string;
  onToggle: (id: string) => void;
  onArchiveToggle: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
}

export function TaskDetailView({
  task,
  userRole,
  onToggle,
  onArchiveToggle,
  onDelete,
}: TaskDetailViewProps) {
  const isArchived = Boolean(task.archivedAtUtc);

  return (
    <div className={styles.viewCard}>
      <div className={styles.row} style={{ alignItems: "center", justifyContent: "space-between" }}>
        <strong style={{ fontSize: "1.125rem", color: "#f8fafc" }}>{task.title}</strong>
        <span className={`${styles.badge} ${taskPriorityBadgeClass[task.priority] ?? styles.badgeMedium}`}>
          {taskPriorityLabel[task.priority] ?? "Medium"}
        </span>
      </div>

      <div className={styles.detailGrid}>
        <div>
          <span className={styles.detailLabel}>Status</span>
          <span className={styles.detailValue}>{task.completed ? "Completed" : "In Progress"}</span>
        </div>
        <div>
          <span className={styles.detailLabel}>Due date</span>
          <span className={styles.detailValue}>
            {task.dueAtUtc ? `Due ${task.dueAtUtc.slice(0, 10)}` : "No due date"}
          </span>
        </div>
        <div>
          <span className={styles.detailLabel}>Created</span>
          <span className={styles.detailValue}>
            {task.createdAtUtc ? new Date(task.createdAtUtc).toLocaleString() : "—"}
          </span>
        </div>
      </div>

      <div className={styles.row} style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={() => onToggle(task.id)} className={styles.primaryButton}>
          {task.completed ? "Mark Active" : "Mark Completed"}
        </button>
        <button
          type="button"
          onClick={() => onArchiveToggle(task.id, !isArchived)}
          className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
        >
          {isArchived ? <RestoreIcon /> : <ArchiveIcon />}
          <span>{isArchived ? "Restore Task" : "Archive Task"}</span>
        </button>
        {userRole === "Admin" && (
          <button type="button" onClick={() => onDelete(task.id)} className={styles.dangerButton}>
            Delete Task
          </button>
        )}
      </div>
    </div>
  );
}
