"use client";

import type { EventItem } from "@/gen/schedule/v1/events_pb";
import { TaskPriority, type TaskItem } from "@/gen/tasks/v1/tasks_pb";
import { EditIcon, EventIcon, EyeIcon, PinIcon, PlusIcon, TaskIcon } from "./Icons";
import styles from "./Workspace.module.css";

interface DashboardViewProps {
  tasks: TaskItem[];
  events: EventItem[];
  loadingTasks: boolean;
  loadingEvents: boolean;
  onCreateTask: (presetPriority?: TaskPriority) => void;
  onViewTask: (task: TaskItem) => void;
  onToggleTask: (id: string) => void;
  onSelectPriorityTasks: (priority: TaskPriority) => void;
  onCreateEvent: () => void;
  onViewEvent: (evt: EventItem) => void;
  onEditEvent: (evt: EventItem) => void;
  onNavigateView: (view: "tasks" | "schedule") => void;
}

const PRIORITY_CATEGORIES = [
  { priority: TaskPriority.HIGH, label: "High Focus", cardClass: styles.categoryHigh },
  { priority: TaskPriority.MEDIUM, label: "Medium Flow", cardClass: styles.categoryMedium },
  { priority: TaskPriority.LOW, label: "Low Backlog", cardClass: styles.categoryLow },
];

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

export function DashboardView({
  tasks,
  events,
  loadingTasks,
  loadingEvents,
  onCreateTask,
  onViewTask,
  onToggleTask,
  onSelectPriorityTasks,
  onCreateEvent,
  onViewEvent,
  onEditEvent,
  onNavigateView,
}: DashboardViewProps) {
  const activeTasks = tasks.filter((t) => !t.completed);
  const completedTasks = tasks.filter((t) => t.completed);
  const highPriorityOpen = activeTasks.filter((t) => t.priority === TaskPriority.HIGH).length;
  const previewTasks = (activeTasks.length > 0 ? activeTasks : tasks).slice(0, 4);
  const previewEvents = events.slice(0, 4);

  return (
    <div aria-label="Dashboard overview">
      <div className={styles.kpiGrid} aria-label="Workspace summary metrics">
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Active To-Dos</span>
          <span className={styles.kpiValue}>{activeTasks.length}</span>
          <span className={styles.kpiHint}>{tasks.length} total tracked</span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Completed</span>
          <span className={styles.kpiValue}>{completedTasks.length}</span>
          <span className={styles.kpiHint}>
            {tasks.length > 0 ? `${Math.round((completedTasks.length / tasks.length) * 100)}%` : "0%"} completion
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>High Focus Open</span>
          <span className={styles.kpiValue}>{highPriorityOpen}</span>
          <span className={styles.kpiHint}>Needs priority attention</span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Scheduled Events</span>
          <span className={styles.kpiValue}>{events.length}</span>
          <span className={styles.kpiHint}>Across calendar timeline</span>
        </div>
      </div>

      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <TaskIcon className={styles.iconTask} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Focus Categories</h3>
        </div>
        <button type="button" onClick={() => onNavigateView("tasks")} className={styles.linkButton}>
          All tasks →
        </button>
      </div>

      <div className={styles.categoryGrid} aria-label="Dashboard priority categories">
        {PRIORITY_CATEGORIES.map((cat) => {
          const matching = tasks.filter((t) => t.priority === cat.priority);
          const doneCount = matching.filter((t) => t.completed).length;
          const pct = matching.length > 0 ? Math.round((doneCount / matching.length) * 100) : 0;

          return (
            <div key={cat.priority} className={`${styles.categoryCard} ${cat.cardClass}`}>
              <button
                type="button"
                onClick={() => onSelectPriorityTasks(cat.priority)}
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
                onClick={() => onCreateTask(cat.priority)}
                className={styles.categoryPlusButton}
              >
                +
              </button>
            </div>
          );
        })}
      </div>

      <div className={styles.dashboardSplit}>
        <section aria-label="Dashboard tasks preview" className={styles.dashboardPane}>
          <div className={styles.sectionHeader} style={{ marginBottom: 0 }}>
            <div className={styles.row} style={{ alignItems: "center", gap: "0.45rem" }}>
              <TaskIcon className={styles.iconTask} width={17} height={17} />
              <h3 className={styles.sectionTitle}>Tasks Preview</h3>
            </div>
            <button
              type="button"
              onClick={() => onCreateTask()}
              className={`${styles.primaryButton} ${styles.inlineIconButton}`}
              style={{ padding: "0.4rem 0.75rem", fontSize: "0.8125rem" }}
            >
              <PlusIcon />
              <span>New Task</span>
            </button>
          </div>

          {loadingTasks ? (
            <p className={styles.muted} style={{ margin: 0 }}>
              Loading tasks...
            </p>
          ) : previewTasks.length === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.muted} style={{ margin: 0 }}>
                No tasks created yet.
              </p>
            </div>
          ) : (
            <ul className={styles.list}>
              {previewTasks.map((task) => (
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
                        <TaskIcon className={styles.iconTask} width={14} height={14} />
                        <span className={task.completed ? styles.titleCompleted : styles.titleActive}>
                          {task.title}
                        </span>
                      </div>
                      <div className={styles.itemMetaRow}>
                        <span className={`${styles.badge} ${priorityBadgeClass[task.priority] ?? styles.badgeMedium}`}>
                          {priorityLabel[task.priority] ?? "Medium"}
                        </span>
                        {task.dueAtUtc && (
                          <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                            Due {task.dueAtUtc.slice(0, 10)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewTask(task)}
                    aria-label={`View task ${task.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <EyeIcon />
                    <span>View</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button type="button" onClick={() => onNavigateView("tasks")} className={styles.linkButton}>
            Manage all tasks →
          </button>
        </section>

        <section aria-label="Dashboard schedule preview" className={styles.dashboardPane}>
          <div className={styles.sectionHeader} style={{ marginBottom: 0 }}>
            <div className={styles.row} style={{ alignItems: "center", gap: "0.45rem" }}>
              <EventIcon className={styles.iconEvent} width={17} height={17} />
              <h3 className={styles.sectionTitle}>Upcoming Schedule</h3>
            </div>
            <button
              type="button"
              onClick={onCreateEvent}
              className={`${styles.primaryButton} ${styles.inlineIconButton}`}
              style={{ padding: "0.4rem 0.75rem", fontSize: "0.8125rem" }}
            >
              <PlusIcon />
              <span>New Event</span>
            </button>
          </div>

          {loadingEvents ? (
            <p className={styles.muted} style={{ margin: 0 }}>
              Loading events...
            </p>
          ) : previewEvents.length === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.muted} style={{ margin: 0 }}>
                No events scheduled yet.
              </p>
            </div>
          ) : (
            <ul className={styles.list}>
              {previewEvents.map((evt) => (
                <li key={evt.id} className={styles.listItem}>
                  <div className={styles.itemContent}>
                    <div className={styles.itemTitleRow}>
                      <EventIcon className={styles.iconEvent} width={14} height={14} />
                      <strong className={styles.titleActive}>{evt.title}</strong>
                    </div>
                    <div className={styles.itemMetaRow}>
                      <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                        {new Date(evt.startAtUtc).toLocaleString()}
                      </span>
                      {evt.location && (
                        <span
                          className={styles.muted}
                          style={{ fontSize: "0.8125rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                        >
                          <PinIcon />
                          <span>{evt.location}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={styles.row} style={{ gap: "0.4rem" }}>
                    <button
                      type="button"
                      onClick={() => onViewEvent(evt)}
                      aria-label={`View event ${evt.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <EyeIcon />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditEvent(evt)}
                      aria-label={`Edit event ${evt.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <EditIcon />
                      <span>Edit</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <button type="button" onClick={() => onNavigateView("schedule")} className={styles.linkButton}>
            View in schedule →
          </button>
        </section>
      </div>
    </div>
  );
}
