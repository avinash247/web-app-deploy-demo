"use client";

import { useMemo, useState } from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import type { TaskItem } from "@/gen/tasks/v1/tasks_pb";
import {
  EventIcon,
  EyeIcon,
  HistoryIcon,
  PinIcon,
  RestoreIcon,
  TaskIcon,
  TrashIcon,
} from "./Icons";
import { taskPriorityBadgeClass, taskPriorityLabel } from "./TodoPanel";
import styles from "./Workspace.module.css";

export type ArchiveWindowPreset = "2m" | "30d" | "7d";
type ArchiveTypeFilter = "all" | "tasks" | "events";

interface ArchivePanelProps {
  archivedTasks: TaskItem[];
  archivedEvents: EventItem[];
  loading: boolean;
  error: string | null;
  feedback: string | null;
  userRole: string;
  windowPreset: ArchiveWindowPreset;
  windowLabel: string;
  onWindowChange: (next: ArchiveWindowPreset) => void;
  onDismissFeedback: () => void;
  onRestoreTask: (id: string) => void;
  onRestoreEvent: (id: string) => void;
  onViewTask: (task: TaskItem) => void;
  onViewEvent: (evt: EventItem) => void;
  onDeleteTask: (id: string) => void;
  onDeleteEvent: (id: string) => void;
  onBack: () => void;
}

type HistoryEntry =
  | { kind: "task"; archivedMs: number; item: TaskItem }
  | { kind: "event"; archivedMs: number; item: EventItem };

export function ArchivePanel({
  archivedTasks,
  archivedEvents,
  loading,
  error,
  feedback,
  userRole,
  windowPreset,
  windowLabel,
  onWindowChange,
  onDismissFeedback,
  onRestoreTask,
  onRestoreEvent,
  onViewTask,
  onViewEvent,
  onDeleteTask,
  onDeleteEvent,
  onBack,
}: ArchivePanelProps) {
  const [typeFilter, setTypeFilter] = useState<ArchiveTypeFilter>("all");
  const [filterQuery, setFilterQuery] = useState("");

  const entries = useMemo(() => {
    const normalized = filterQuery.trim().toLowerCase();
    const list: HistoryEntry[] = [];

    if (typeFilter === "all" || typeFilter === "tasks") {
      for (const task of archivedTasks) {
        if (normalized && !task.title.toLowerCase().includes(normalized)) {
          continue;
        }
        list.push({
          kind: "task",
          archivedMs: task.archivedAtUtc ? new Date(task.archivedAtUtc).getTime() : 0,
          item: task,
        });
      }
    }

    if (typeFilter === "all" || typeFilter === "events") {
      for (const evt of archivedEvents) {
        if (
          normalized &&
          !evt.title.toLowerCase().includes(normalized) &&
          !evt.location.toLowerCase().includes(normalized) &&
          !evt.description.toLowerCase().includes(normalized)
        ) {
          continue;
        }
        list.push({
          kind: "event",
          archivedMs: evt.archivedAtUtc ? new Date(evt.archivedAtUtc).getTime() : 0,
          item: evt,
        });
      }
    }

    return list.sort((a, b) => b.archivedMs - a.archivedMs);
  }, [archivedEvents, archivedTasks, filterQuery, typeFilter]);

  const totalCount = archivedTasks.length + archivedEvents.length;

  return (
    <div aria-label="Archive history">
      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <HistoryIcon className={styles.iconEvent} width={18} height={18} />
          <div>
            <h3 className={styles.sectionTitle}>Archive & 2-Month History</h3>
            <span className={styles.muted} style={{ fontSize: "0.78rem" }}>
              Window: {windowLabel}
            </span>
          </div>
        </div>
        <button type="button" onClick={onBack} className={styles.secondaryButton}>
          ← Back
        </button>
      </div>

      <div className={styles.chipGroup} aria-label="Archive timeframe">
        <button
          type="button"
          aria-pressed={windowPreset === "2m"}
          onClick={() => onWindowChange("2m")}
          className={`${styles.chip} ${windowPreset === "2m" ? styles.chipActive : ""}`}
        >
          Last 2 Months
        </button>
        <button
          type="button"
          aria-pressed={windowPreset === "30d"}
          onClick={() => onWindowChange("30d")}
          className={`${styles.chip} ${windowPreset === "30d" ? styles.chipActive : ""}`}
        >
          Last 30 Days
        </button>
        <button
          type="button"
          aria-pressed={windowPreset === "7d"}
          onClick={() => onWindowChange("7d")}
          className={`${styles.chip} ${windowPreset === "7d" ? styles.chipActive : ""}`}
        >
          Last 7 Days
        </button>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.chipGroup} aria-label="Archive type filter" style={{ marginBottom: 0 }}>
          <button
            type="button"
            aria-pressed={typeFilter === "all"}
            onClick={() => setTypeFilter("all")}
            className={`${styles.chip} ${typeFilter === "all" ? styles.chipActive : ""}`}
          >
            All ({totalCount})
          </button>
          <button
            type="button"
            aria-pressed={typeFilter === "tasks"}
            onClick={() => setTypeFilter("tasks")}
            className={`${styles.chip} ${typeFilter === "tasks" ? styles.chipActive : ""}`}
          >
            Tasks ({archivedTasks.length})
          </button>
          <button
            type="button"
            aria-pressed={typeFilter === "events"}
            onClick={() => setTypeFilter("events")}
            className={`${styles.chip} ${typeFilter === "events" ? styles.chipActive : ""}`}
          >
            Events ({archivedEvents.length})
          </button>
        </div>

        <input
          type="search"
          aria-label="Filter archive history"
          placeholder="Filter archived items..."
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          className={styles.inputCompact}
        />
      </div>

      {feedback && (
        <div role="status" className={styles.toast}>
          <span>{feedback}</span>
          <button
            type="button"
            onClick={onDismissFeedback}
            aria-label="Dismiss archive notification"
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
        <p className={styles.muted}>Loading 2-month archive history...</p>
      ) : entries.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.muted} style={{ margin: 0 }}>
            No archived tasks or events found in this timeframe.
          </p>
        </div>
      ) : (
        <ul className={styles.list}>
          {entries.map((entry) => {
            if (entry.kind === "task") {
              const task = entry.item;
              return (
                <li key={`arch-task-${task.id}`} className={styles.listItem}>
                  <div className={styles.itemContent}>
                    <div className={styles.itemTitleRow}>
                      <TaskIcon className={styles.iconTask} width={15} height={15} />
                      <span className={task.completed ? styles.titleCompleted : styles.titleActive}>
                        {task.title}
                      </span>
                    </div>
                    <div className={styles.itemMetaRow}>
                      <span
                        className={`${styles.badge} ${taskPriorityBadgeClass[task.priority] ?? styles.badgeMedium}`}
                      >
                        {taskPriorityLabel[task.priority] ?? "Medium"}
                      </span>
                      <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                        Archived {task.archivedAtUtc ? task.archivedAtUtc.slice(0, 10) : "recently"}
                      </span>
                    </div>
                  </div>
                  <div className={styles.row} style={{ gap: "0.45rem" }}>
                    <button
                      type="button"
                      onClick={() => onViewTask(task)}
                      aria-label={`View archived task ${task.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <EyeIcon />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRestoreTask(task.id)}
                      aria-label={`Restore task ${task.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <RestoreIcon />
                      <span>Restore</span>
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
            }

            const evt = entry.item;
            return (
              <li key={`arch-evt-${evt.id}`} className={styles.listItem}>
                <div className={styles.itemContent}>
                  <div className={styles.itemTitleRow}>
                    <EventIcon className={styles.iconEvent} width={15} height={15} />
                    <strong className={styles.titleActive}>{evt.title}</strong>
                  </div>
                  <div className={styles.itemMetaRow}>
                    <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                      {new Date(evt.startAtUtc).toLocaleString()}
                    </span>
                    {evt.location && (
                      <span
                        className={styles.muted}
                        style={{
                          fontSize: "0.8125rem",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.25rem",
                        }}
                      >
                        <PinIcon />
                        <span>{evt.location}</span>
                      </span>
                    )}
                    <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                      Archived {evt.archivedAtUtc ? evt.archivedAtUtc.slice(0, 10) : "recently"}
                    </span>
                  </div>
                </div>
                <div className={styles.row} style={{ gap: "0.45rem" }}>
                  <button
                    type="button"
                    onClick={() => onViewEvent(evt)}
                    aria-label={`View archived event ${evt.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <EyeIcon />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRestoreEvent(evt.id)}
                    aria-label={`Restore event ${evt.title}`}
                    className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                  >
                    <RestoreIcon />
                    <span>Restore</span>
                  </button>
                  {userRole === "Admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteEvent(evt.id)}
                      aria-label={`Delete event ${evt.title}`}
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
