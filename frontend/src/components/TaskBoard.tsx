"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import { TaskPriority, type TaskItem } from "@/gen/tasks/v1/tasks_pb";
import { getCurrentUser, logoutSession, type AuthUser } from "@/lib/authClient";
import { getErrorMessage, isUnauthenticatedError } from "@/lib/errorUtils";
import {
  createEventClient,
  createTaskClient,
  type EventServiceClient,
  type TaskServiceClient,
} from "@/lib/grpcClient";
import {
  EditIcon,
  EventIcon,
  EyeIcon,
  PinIcon,
  SearchIcon,
  TaskIcon,
  TrashIcon,
} from "./Icons";
import { eventMatchesSearch, SchedulePanel, type SchedulePanelHandle } from "./SchedulePanel";
import { SignInForm } from "./SignInForm";
import { TodoPanel, type TodoPanelHandle } from "./TodoPanel";
import styles from "./Workspace.module.css";

interface TaskBoardProps {
  client?: TaskServiceClient;
  eventClient?: EventServiceClient;
}

export interface WorkspaceTaskStats {
  total: number;
  completed: number;
}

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

export function TaskBoard({ client, eventClient }: TaskBoardProps) {
  const grpcTaskClient = useMemo(() => client ?? createTaskClient(), [client]);
  const grpcEventClient = useMemo(() => eventClient ?? createEventClient(), [eventClient]);

  const todoPanelRef = useRef<TodoPanelHandle | null>(null);
  const schedulePanelRef = useRef<SchedulePanelHandle | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"tasks" | "schedule">("tasks");
  const [taskStats, setTaskStats] = useState<WorkspaceTaskStats>({ total: 0, completed: 0 });

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [inspectingFromSearch, setInspectingFromSearch] = useState(false);

  const [tasksSnapshot, setTasksSnapshot] = useState<TaskItem[]>([]);
  const [eventsSnapshot, setEventsSnapshot] = useState<EventItem[]>([]);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(handle);
  }, [searchInput]);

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
          setAuthMessage(getErrorMessage(err, "Failed to check session"));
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

  const handleSessionExpired = useCallback(() => {
    setUser(null);
    setAuthMessage("Your session expired. Please sign in again.");
  }, []);

  const handleSignOut = async () => {
    try {
      await logoutSession();
      setUser(null);
      setAuthMessage(null);
      setTaskStats({ total: 0, completed: 0 });
      setTasksSnapshot([]);
      setEventsSnapshot([]);
      setSearchInput("");
      setDebouncedSearch("");
      setInspectingFromSearch(false);
    } catch (err) {
      setAuthMessage(getErrorMessage(err, "Failed to sign out"));
    }
  };

  const handleClearSearch = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setInspectingFromSearch(false);
  };

  const handleQuickToggleTask = async (id: string) => {
    try {
      await grpcTaskClient.toggleTask({ id });
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setAuthMessage(getErrorMessage(err, "Failed to toggle task"));
    }
  };

  const handleQuickDeleteTask = async (id: string) => {
    try {
      await grpcTaskClient.deleteTask({ id });
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setAuthMessage(getErrorMessage(err, "Failed to delete task"));
    }
  };

  const handleQuickDeleteEvent = async (id: string) => {
    try {
      await grpcEventClient.deleteEvent({ id });
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setAuthMessage(getErrorMessage(err, "Failed to delete event"));
    }
  };

  const handleInspectTaskFromSearch = (task: TaskItem) => {
    todoPanelRef.current?.openView(task);
    setInspectingFromSearch(true);
    setActiveTab("tasks");
  };

  const handleInspectEventFromSearch = (evt: EventItem, mode: "view" | "edit") => {
    if (mode === "edit") {
      schedulePanelRef.current?.openEdit(evt);
    } else {
      schedulePanelRef.current?.openView(evt);
    }
    setInspectingFromSearch(true);
    setActiveTab("schedule");
  };

  if (authChecking) {
    return (
      <section aria-label="Task board" className={styles.card}>
        <p className={styles.muted} style={{ margin: 0 }}>
          Checking session...
        </p>
      </section>
    );
  }

  if (!user) {
    return (
      <SignInForm
        initialError={authMessage}
        onSignedIn={(signedInUser) => {
          setAuthMessage(null);
          setUser(signedInUser);
        }}
      />
    );
  }

  const completionPct =
    taskStats.total > 0 ? Math.round((taskStats.completed / taskStats.total) * 100) : 0;
  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);
  const avatarInitial = user.username.slice(0, 1).toUpperCase();

  const showUnifiedSearch = Boolean(debouncedSearch) && !inspectingFromSearch;
  const matchingEvents = eventsSnapshot.filter((evt) => eventMatchesSearch(evt, debouncedSearch));

  return (
    <section aria-label="Task board" className={styles.card}>
      <div className={styles.heroBanner}>
        <div className={styles.heroIdentity}>
          <span className={styles.avatar} aria-hidden="true">
            {avatarInitial}
          </span>
          <div>
            <h2 className={styles.heroGreeting}>Hello, {user.username}</h2>
            <span className={styles.userText}>
              Signed in as <strong>{user.username}</strong> ({user.role})
            </span>
          </div>
        </div>

        <div className={styles.heroActions}>
          <div className={styles.heroProgressWrap} aria-label="Task completion progress">
            <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
              <circle
                cx="19"
                cy="19"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="4"
              />
              <circle
                cx="19"
                cy="19"
                r={ringRadius}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                transform="rotate(-90 19 19)"
              />
            </svg>
            <div className={styles.heroProgressLabel}>
              <span>{taskStats.total > 0 ? "You are on track" : "Ready to plan"}</span>
              <span className={styles.heroProgressValue}>
                {completionPct}% ({taskStats.completed}/{taskStats.total})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className={styles.headerSignOutButton}
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className={styles.searchHeroBox}>
        <SearchIcon className={styles.muted} />
        <input
          type="search"
          aria-label="Search tasks and events"
          placeholder="Search tasks and events..."
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setInspectingFromSearch(false);
          }}
          className={styles.searchHeroInput}
        />
        {searchInput && (
          <button type="button" onClick={handleClearSearch} className={styles.secondaryButton}>
            Clear
          </button>
        )}
      </div>

      {authMessage && (
        <div role="alert" className={styles.alert}>
          {authMessage}
        </div>
      )}

      {showUnifiedSearch ? (
        <section aria-label="Unified search results" className={styles.searchSectionGroup}>
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>
              Search results for &ldquo;{debouncedSearch}&rdquo; ({tasksSnapshot.length}{" "}
              {tasksSnapshot.length === 1 ? "task" : "tasks"} · {matchingEvents.length}{" "}
              {matchingEvents.length === 1 ? "event" : "events"})
            </h3>
            <button type="button" onClick={handleClearSearch} className={styles.linkButton}>
              Clear search
            </button>
          </div>

          <div className={styles.searchSectionBlock} aria-label="Matching tasks">
            <div className={styles.row} style={{ alignItems: "center", gap: "0.45rem" }}>
              <TaskIcon className={styles.iconTask} width={17} height={17} />
              <strong style={{ color: "#f8fafc" }}>Tasks ({tasksSnapshot.length})</strong>
            </div>
            {tasksSnapshot.length === 0 ? (
              <p className={styles.muted} style={{ margin: 0 }}>
                No matching tasks found.
              </p>
            ) : (
              <ul className={styles.list}>
                {tasksSnapshot.map((task) => (
                  <li key={task.id} className={styles.listItem}>
                    <div className={styles.itemMain}>
                      <input
                        type="checkbox"
                        checked={task.completed}
                        onChange={() => void handleQuickToggleTask(task.id)}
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
                            <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                              Due {task.dueAtUtc.slice(0, 10)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className={styles.row} style={{ gap: "0.45rem" }}>
                      <button
                        type="button"
                        onClick={() => handleInspectTaskFromSearch(task)}
                        aria-label={`View task ${task.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EyeIcon />
                        <span>View</span>
                      </button>
                      {user.role === "Admin" && (
                        <button
                          type="button"
                          onClick={() => void handleQuickDeleteTask(task.id)}
                          aria-label={`Delete ${task.title}`}
                          className={`${styles.dangerButton} ${styles.inlineIconButton}`}
                        >
                          <TrashIcon />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.searchSectionBlock} aria-label="Matching events">
            <div className={styles.row} style={{ alignItems: "center", gap: "0.45rem" }}>
              <EventIcon className={styles.iconEvent} width={17} height={17} />
              <strong style={{ color: "#f8fafc" }}>Events ({matchingEvents.length})</strong>
            </div>
            {matchingEvents.length === 0 ? (
              <p className={styles.muted} style={{ margin: 0 }}>
                No matching events found.
              </p>
            ) : (
              <ul className={styles.list}>
                {matchingEvents.map((evt) => (
                  <li key={evt.id} className={styles.listItem}>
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
                            style={{ fontSize: "0.8125rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                          >
                            <PinIcon />
                            <span>{evt.location}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className={styles.row} style={{ gap: "0.45rem" }}>
                      <button
                        type="button"
                        onClick={() => handleInspectEventFromSearch(evt, "view")}
                        aria-label={`View event ${evt.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EyeIcon />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInspectEventFromSearch(evt, "edit")}
                        aria-label={`Edit event ${evt.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EditIcon />
                        <span>Edit</span>
                      </button>
                      {user.role === "Admin" && (
                        <button
                          type="button"
                          onClick={() => void handleQuickDeleteEvent(evt.id)}
                          aria-label={`Delete event ${evt.title}`}
                          className={`${styles.dangerButton} ${styles.inlineIconButton}`}
                        >
                          <TrashIcon />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : (
        <div role="tablist" aria-label="Workspace views" className={styles.tabBar}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "tasks"}
            onClick={() => {
              setActiveTab("tasks");
              setInspectingFromSearch(false);
            }}
            className={`${styles.tab} ${activeTab === "tasks" ? styles.tabActive : ""}`}
          >
            <TaskIcon width={16} height={16} />
            <span>To-Do Tasks</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "schedule"}
            onClick={() => {
              setActiveTab("schedule");
              setInspectingFromSearch(false);
            }}
            className={`${styles.tab} ${activeTab === "schedule" ? styles.tabActive : ""}`}
          >
            <EventIcon width={16} height={16} />
            <span>Schedule & Events</span>
          </button>
        </div>
      )}

      <TodoPanel
        ref={todoPanelRef}
        user={user}
        client={grpcTaskClient}
        searchQuery={debouncedSearch}
        refreshNonce={refreshNonce}
        suppressRender={showUnifiedSearch || activeTab !== "tasks"}
        onSessionExpired={handleSessionExpired}
        onStatsChange={setTaskStats}
        onTasksChange={setTasksSnapshot}
        onSwitchToSchedule={() => {
          handleClearSearch();
          setActiveTab("schedule");
        }}
      />

      <SchedulePanel
        ref={schedulePanelRef}
        user={user}
        client={grpcEventClient}
        searchQuery={debouncedSearch}
        refreshNonce={refreshNonce}
        suppressRender={showUnifiedSearch || activeTab !== "schedule"}
        onSessionExpired={handleSessionExpired}
        onEventsChange={setEventsSnapshot}
        onSwitchToTasks={() => {
          handleClearSearch();
          setActiveTab("tasks");
        }}
      />
    </section>
  );
}
