"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  loadUserProfilePreferences,
  saveUserProfilePreferences,
  type NavView,
  type UserProfilePreferences,
} from "@/lib/profilePreferences";
import { ArchivePanel, type ArchiveWindowPreset } from "./ArchivePanel";
import { DashboardView } from "./DashboardView";
import { Drawer } from "./Drawer";
import {
  DashboardIcon,
  EditIcon,
  EventIcon,
  EyeIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TaskIcon,
  TrashIcon,
  UserIcon,
} from "./Icons";
import { ProfilePanel } from "./ProfilePanel";
import {
  EventDetailView,
  EventForm,
  eventMatchesSearch,
  SchedulePanel,
} from "./SchedulePanel";
import { SignInForm } from "./SignInForm";
import {
  TaskCreateForm,
  TaskDetailView,
  taskPriorityBadgeClass,
  taskPriorityLabel,
  TodoPanel,
  type TaskStatusFilter,
} from "./TodoPanel";
import styles from "./Workspace.module.css";

interface TaskBoardProps {
  client?: TaskServiceClient;
  eventClient?: EventServiceClient;
}

type DrawerState =
  | { kind: "closed" }
  | { kind: "create-task"; presetPriority: TaskPriority; switchable?: boolean }
  | { kind: "view-task"; taskId: string }
  | { kind: "create-event"; switchable?: boolean }
  | { kind: "view-event"; eventId: string }
  | { kind: "edit-event"; eventId: string };

export function TaskBoard({ client, eventClient }: TaskBoardProps) {
  const grpcTaskClient = useMemo(() => client ?? createTaskClient(), [client]);
  const grpcEventClient = useMemo(() => eventClient ?? createEventClient(), [eventClient]);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<NavView | "archive">("dashboard");
  const [returnFromArchiveView, setReturnFromArchiveView] = useState<NavView>("tasks");
  const [profilePrefs, setProfilePrefs] = useState<UserProfilePreferences | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [allTasksSnapshot, setAllTasksSnapshot] = useState<TaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority>(TaskPriority.UNSPECIFIED);
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>("all");

  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventFeedback, setEventFeedback] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const [archiveWindow, setArchiveWindow] = useState<ArchiveWindowPreset>("2m");
  const [archivedTasks, setArchivedTasks] = useState<TaskItem[]>([]);
  const [archivedEvents, setArchivedEvents] = useState<EventItem[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveFeedback, setArchiveFeedback] = useState<string | null>(null);

  const [drawer, setDrawer] = useState<DrawerState>({ kind: "closed" });
  const [drawerSubmitting, setDrawerSubmitting] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const applyAuthenticatedUser = useCallback((signedInUser: AuthUser) => {
    const prefs = loadUserProfilePreferences(signedInUser.username);
    setUser(signedInUser);
    setProfilePrefs(prefs);
    setActiveView(prefs.defaultView);
    setIncludeCompleted(prefs.defaultIncludeCompleted);
    setTasksLoading(true);
    setEventsLoading(true);
    setAuthMessage(null);
  }, []);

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
        if (!cancelled && session) {
          applyAuthenticatedUser(session);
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
  }, [applyAuthenticatedUser]);

  const handleSessionExpired = useCallback(() => {
    setUser(null);
    setProfilePrefs(null);
    setDrawer({ kind: "closed" });
    setAuthMessage("Your session expired. Please sign in again.");
  }, []);

  const computeArchiveBounds = useCallback((preset: ArchiveWindowPreset) => {
    const end = new Date();
    const start = new Date(end);
    if (preset === "7d") {
      start.setDate(start.getDate() - 7);
    } else if (preset === "30d") {
      start.setDate(start.getDate() - 30);
    } else {
      start.setMonth(start.getMonth() - 2);
    }
    return {
      fromUtc: start.toISOString(),
      toUtc: end.toISOString(),
      label: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
    };
  }, []);

  const fetchArchiveHistory = useCallback(
    async (preset: ArchiveWindowPreset = archiveWindow) => {
      if (!user) {
        return;
      }
      const bounds = computeArchiveBounds(preset);
      setArchiveLoading(true);
      try {
        const [taskRes, eventRes] = await Promise.all([
          grpcTaskClient.listTasks({
            includeCompleted: true,
            archivedOnly: true,
            fromUtc: bounds.fromUtc,
            toUtc: bounds.toUtc,
          }),
          grpcEventClient.listEvents({
            archivedOnly: true,
            fromUtc: bounds.fromUtc,
            toUtc: bounds.toUtc,
          }),
        ]);
        setArchivedTasks(taskRes.tasks);
        setArchivedEvents(eventRes.events);
        setArchiveError(null);
      } catch (err) {
        if (isUnauthenticatedError(err)) {
          handleSessionExpired();
          return;
        }
        setArchiveError(getErrorMessage(err, "Failed to load archive history"));
      } finally {
        setArchiveLoading(false);
      }
    },
    [archiveWindow, computeArchiveBounds, grpcEventClient, grpcTaskClient, handleSessionExpired, user]
  );

  const fetchTasks = useCallback(
    async (signal?: { cancelled: boolean }) => {
      if (!user) {
        return;
      }
      const isUnfiltered =
        includeCompleted && !debouncedSearch && priorityFilter === TaskPriority.UNSPECIFIED;
      try {
        const res = await grpcTaskClient.listTasks({
          includeCompleted,
          search: debouncedSearch,
          priorityFilter,
        });
        if (signal?.cancelled) {
          return;
        }
        setTasks(res.tasks);
        setTasksError(null);
        if (isUnfiltered) {
          setAllTasksSnapshot(res.tasks);
        }
      } catch (err) {
        if (signal?.cancelled) {
          return;
        }
        if (isUnauthenticatedError(err)) {
          handleSessionExpired();
          return;
        }
        setTasksError(getErrorMessage(err, "Failed to load tasks"));
      } finally {
        if (!signal?.cancelled) {
          setTasksLoading(false);
        }
      }
    },
    [debouncedSearch, grpcTaskClient, handleSessionExpired, includeCompleted, priorityFilter, user]
  );

  const fetchEvents = useCallback(
    async (signal?: { cancelled: boolean }) => {
      if (!user) {
        return;
      }
      try {
        const res = await grpcEventClient.listEvents({});
        if (signal?.cancelled) {
          return;
        }
        setEvents(res.events);
        setEventsError(null);
      } catch (err) {
        if (signal?.cancelled) {
          return;
        }
        if (isUnauthenticatedError(err)) {
          handleSessionExpired();
          return;
        }
        setEventsError(getErrorMessage(err, "Failed to load events"));
      } finally {
        if (!signal?.cancelled) {
          setEventsLoading(false);
        }
      }
    },
    [grpcEventClient, handleSessionExpired, user]
  );

  useEffect(() => {
    if (!user) {
      return;
    }
    let cancelled = false;
    const isUnfiltered =
      includeCompleted && !debouncedSearch && priorityFilter === TaskPriority.UNSPECIFIED;

    grpcTaskClient
      .listTasks({
        includeCompleted,
        search: debouncedSearch,
        priorityFilter,
      })
      .then((res) => {
        if (!cancelled) {
          setTasks(res.tasks);
          setTasksError(null);
          if (isUnfiltered) {
            setAllTasksSnapshot(res.tasks);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (isUnauthenticatedError(err)) {
            handleSessionExpired();
          } else {
            setTasksError(getErrorMessage(err, "Failed to load tasks"));
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTasksLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, grpcTaskClient, handleSessionExpired, includeCompleted, priorityFilter, user]);

  useEffect(() => {
    if (!user) {
      return;
    }
    let cancelled = false;

    grpcEventClient
      .listEvents({})
      .then((res) => {
        if (!cancelled) {
          setEvents(res.events);
          setEventsError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (isUnauthenticatedError(err)) {
            handleSessionExpired();
          } else {
            setEventsError(getErrorMessage(err, "Failed to load events"));
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setEventsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [grpcEventClient, handleSessionExpired, user]);

  const handleSignOut = async () => {
    try {
      await logoutSession();
      setUser(null);
      setProfilePrefs(null);
      setAuthMessage(null);
      setTasks([]);
      setAllTasksSnapshot([]);
      setEvents([]);
      setSearchInput("");
      setDebouncedSearch("");
      setDrawer({ kind: "closed" });
    } catch (err) {
      setAuthMessage(getErrorMessage(err, "Failed to sign out"));
    }
  };

  const openCreateTaskDrawer = (presetPriority?: TaskPriority) => {
    setDrawerError(null);
    setTaskFeedback(null);
    setDrawer({
      kind: "create-task",
      presetPriority:
        presetPriority ?? profilePrefs?.defaultTaskPriority ?? TaskPriority.MEDIUM,
    });
  };

  const openCreateEventDrawer = () => {
    setDrawerError(null);
    setEventFeedback(null);
    setDrawer({ kind: "create-event" });
  };

  const handleCreateTask = async (payload: {
    title: string;
    priority: TaskPriority;
    dueAtUtc: string;
  }) => {
    setDrawerSubmitting(true);
    setDrawerError(null);
    try {
      await grpcTaskClient.createTask(payload);
      setDrawer({ kind: "closed" });
      setTaskFeedback("Task added.");
      await fetchTasks();
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setDrawerError(getErrorMessage(err, "Failed to create task"));
    } finally {
      setDrawerSubmitting(false);
    }
  };

  const handleToggleTask = async (id: string) => {
    setTasksError(null);
    setTaskFeedback(null);
    try {
      await grpcTaskClient.toggleTask({ id });
      await fetchTasks();
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setTasksError(getErrorMessage(err, "Failed to toggle task"));
    }
  };

  const handleDeleteTask = async (id: string) => {
    setTasksError(null);
    setTaskFeedback(null);
    setArchiveFeedback(null);
    try {
      await grpcTaskClient.deleteTask({ id });
      if (drawer.kind === "view-task" && drawer.taskId === id) {
        setDrawer({ kind: "closed" });
      }
      setTaskFeedback("Task deleted.");
      await fetchTasks();
      if (activeView === "archive") {
        await fetchArchiveHistory();
      }
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setTasksError(getErrorMessage(err, "Failed to delete task"));
    }
  };

  const handleArchiveTask = async (id: string, archived: boolean) => {
    setTasksError(null);
    setTaskFeedback(null);
    setArchiveError(null);
    setArchiveFeedback(null);
    try {
      await grpcTaskClient.archiveTask({ id, archived });
      if (drawer.kind === "view-task" && drawer.taskId === id) {
        setDrawer({ kind: "closed" });
      }
      if (archived) {
        setTaskFeedback("Task archived.");
      } else {
        setArchiveFeedback("Task restored.");
      }
      await fetchTasks();
      if (activeView === "archive") {
        await fetchArchiveHistory();
      }
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      const message = getErrorMessage(
        err,
        archived ? "Failed to archive task" : "Failed to restore task"
      );
      if (activeView === "archive") {
        setArchiveError(message);
      } else {
        setTasksError(message);
      }
    }
  };

  const handleSaveEvent = async (payload: {
    id?: string;
    title: string;
    description: string;
    location: string;
    startAtUtc: string;
    endAtUtc: string;
  }) => {
    setDrawerSubmitting(true);
    setDrawerError(null);
    try {
      if (payload.id) {
        await grpcEventClient.updateEvent({
          id: payload.id,
          title: payload.title,
          description: payload.description,
          location: payload.location,
          startAtUtc: payload.startAtUtc,
          endAtUtc: payload.endAtUtc,
        });
        setEventFeedback("Event updated.");
      } else {
        await grpcEventClient.createEvent({
          title: payload.title,
          description: payload.description,
          location: payload.location,
          startAtUtc: payload.startAtUtc,
          endAtUtc: payload.endAtUtc,
        });
        setEventFeedback("Event scheduled.");
      }
      setDrawer({ kind: "closed" });
      await fetchEvents();
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setDrawerError(
        getErrorMessage(err, payload.id ? "Failed to update event" : "Failed to schedule event")
      );
    } finally {
      setDrawerSubmitting(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    setEventsError(null);
    setEventFeedback(null);
    setArchiveFeedback(null);
    try {
      await grpcEventClient.deleteEvent({ id });
      if (
        (drawer.kind === "view-event" || drawer.kind === "edit-event") &&
        drawer.eventId === id
      ) {
        setDrawer({ kind: "closed" });
      }
      setEventFeedback("Event deleted.");
      await fetchEvents();
      if (activeView === "archive") {
        await fetchArchiveHistory();
      }
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      setEventsError(getErrorMessage(err, "Failed to delete event"));
    }
  };

  const handleArchiveEvent = async (id: string, archived: boolean) => {
    setEventsError(null);
    setEventFeedback(null);
    setArchiveError(null);
    setArchiveFeedback(null);
    try {
      await grpcEventClient.archiveEvent({ id, archived });
      if (
        (drawer.kind === "view-event" || drawer.kind === "edit-event") &&
        drawer.eventId === id
      ) {
        setDrawer({ kind: "closed" });
      }
      if (archived) {
        setEventFeedback("Event archived.");
      } else {
        setArchiveFeedback("Event restored.");
      }
      await fetchEvents();
      if (activeView === "archive") {
        await fetchArchiveHistory();
      }
    } catch (err) {
      if (isUnauthenticatedError(err)) {
        handleSessionExpired();
        return;
      }
      const message = getErrorMessage(
        err,
        archived ? "Failed to archive event" : "Failed to restore event"
      );
      if (activeView === "archive") {
        setArchiveError(message);
      } else {
        setEventsError(message);
      }
    }
  };

  const openArchiveView = (fromView: NavView) => {
    setReturnFromArchiveView(fromView);
    setSearchInput("");
    setDebouncedSearch("");
    setArchiveFeedback(null);
    setActiveView("archive");
    void fetchArchiveHistory(archiveWindow);
  };

  const handleSavePreferences = (next: UserProfilePreferences) => {
    if (!user) {
      return;
    }
    saveUserProfilePreferences(user.username, next);
    setProfilePrefs(next);
    setIncludeCompleted(next.defaultIncludeCompleted);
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
        onSignedIn={(signedInUser) => applyAuthenticatedUser(signedInUser)}
      />
    );
  }

  const statsSource =
    includeCompleted && !debouncedSearch && priorityFilter === TaskPriority.UNSPECIFIED
      ? tasks
      : allTasksSnapshot.length > 0
        ? allTasksSnapshot
        : tasks;

  const totalStatsCount = statsSource.length;
  const completedStatsCount = statsSource.filter((t) => t.completed).length;
  const completionPct =
    totalStatsCount > 0 ? Math.round((completedStatsCount / totalStatsCount) * 100) : 0;
  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);

  const effectiveDisplayName = profilePrefs?.displayName || user.username;
  const avatarInitial = effectiveDisplayName.slice(0, 1).toUpperCase();
  const matchingEvents = events.filter((evt) => eventMatchesSearch(evt, debouncedSearch));
  const showUnifiedSearch = Boolean(debouncedSearch);

  const activeTaskInDrawer =
    drawer.kind === "view-task"
      ? tasks.find((t) => t.id === drawer.taskId) ??
        archivedTasks.find((t) => t.id === drawer.taskId) ??
        null
      : null;
  const activeEventInDrawer =
    drawer.kind === "view-event" || drawer.kind === "edit-event"
      ? events.find((e) => e.id === drawer.eventId) ??
        archivedEvents.find((e) => e.id === drawer.eventId) ??
        null
      : null;

  const drawerMeta = (() => {
    if (drawer.kind === "create-task") {
      return {
        title: "Create New Task",
        subtitle: "Add a To-Do item with priority and optional due date",
        icon: <TaskIcon className={styles.iconTask} width={20} height={20} />,
      };
    }
    if (drawer.kind === "view-task") {
      return {
        title: "Task Details",
        subtitle: "Inspect status, due date, and role actions",
        icon: <TaskIcon className={styles.iconTask} width={20} height={20} />,
      };
    }
    if (drawer.kind === "create-event") {
      return {
        title: "Schedule New Event",
        subtitle: "Book a meeting or milestone on your timeline",
        icon: <EventIcon className={styles.iconEvent} width={20} height={20} />,
      };
    }
    if (drawer.kind === "edit-event") {
      return {
        title: "Edit Event",
        subtitle: "Reschedule time or update agenda and location",
        icon: <EventIcon className={styles.iconEvent} width={20} height={20} />,
      };
    }
    if (drawer.kind === "view-event") {
      return {
        title: "Event Details",
        subtitle: "Review schedule window, location, and notes",
        icon: <EventIcon className={styles.iconEvent} width={20} height={20} />,
      };
    }
    return { title: "", subtitle: undefined, icon: undefined };
  })();

  return (
    <section aria-label="Task board" className={styles.workspaceShell}>
      <h1 className={styles.srOnly}>Nudge</h1>
      {activeView === "dashboard" && !showUnifiedSearch && (
        <div className={styles.heroBanner}>
          <div className={styles.heroIdentity}>
            <span className={styles.avatar} aria-hidden="true">
              {avatarInitial}
            </span>
            <div>
              <h2 className={styles.heroGreeting}>Hello, {effectiveDisplayName}</h2>
              <span className={styles.userText}>
                Signed in as <strong>{user.username}</strong> ({user.role})
                {profilePrefs?.jobTitle ? ` · ${profilePrefs.jobTitle}` : ""}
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
                <span>{totalStatsCount > 0 ? "You are on track" : "Ready to plan"}</span>
                <span className={styles.heroProgressValue}>
                  {completionPct}% ({completedStatsCount}/{totalStatsCount})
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
      )}

      <nav aria-label="Workspace navigation" className={styles.navBar}>
        <button
          type="button"
          aria-label="Dashboard"
          aria-current={activeView === "dashboard" ? "page" : undefined}
          onClick={() => {
            setSearchInput("");
            setDebouncedSearch("");
            setActiveView("dashboard");
          }}
          className={`${styles.navItem} ${styles.navDashboard} ${activeView === "dashboard" && !showUnifiedSearch ? styles.navItemActive : ""}`}
        >
          <DashboardIcon />
          <span className={styles.navLabel}>Dashboard</span>
        </button>
        <button
          type="button"
          aria-label="Tasks"
          aria-current={activeView === "tasks" ? "page" : undefined}
          onClick={() => {
            setSearchInput("");
            setDebouncedSearch("");
            setActiveView("tasks");
          }}
          className={`${styles.navItem} ${styles.navTasks} ${activeView === "tasks" && !showUnifiedSearch ? styles.navItemActive : ""}`}
        >
          <TaskIcon />
          <span className={styles.navLabel}>Tasks</span>
          <span className={styles.navBadge}>{totalStatsCount}</span>
        </button>
        <button
          type="button"
          aria-label="Quick create"
          onClick={() => {
            setDrawerError(null);
            if (activeView === "schedule") {
              setDrawer({ kind: "create-event", switchable: true });
            } else {
              setDrawer({
                kind: "create-task",
                presetPriority: profilePrefs?.defaultTaskPriority ?? TaskPriority.MEDIUM,
                switchable: true,
              });
            }
          }}
          className={styles.navQuickAdd}
        >
          <PlusIcon width={18} height={18} />
          <span className={styles.navQuickAddText}>Quick Add</span>
        </button>
        <button
          type="button"
          aria-label="Events"
          aria-current={activeView === "schedule" ? "page" : undefined}
          onClick={() => {
            setSearchInput("");
            setDebouncedSearch("");
            setActiveView("schedule");
          }}
          className={`${styles.navItem} ${styles.navEvents} ${activeView === "schedule" && !showUnifiedSearch ? styles.navItemActive : ""}`}
        >
          <EventIcon />
          <span className={styles.navLabel}>Events</span>
          <span className={styles.navBadge}>{events.length}</span>
        </button>
        <button
          type="button"
          aria-label="Profile"
          aria-current={activeView === "profile" ? "page" : undefined}
          onClick={() => {
            setSearchInput("");
            setDebouncedSearch("");
            setActiveView("profile");
          }}
          className={`${styles.navItem} ${styles.navProfile} ${activeView === "profile" && !showUnifiedSearch ? styles.navItemActive : ""}`}
        >
          <UserIcon />
          <span className={styles.navLabel}>Profile</span>
        </button>
      </nav>

      {activeView !== "profile" && activeView !== "archive" && (
        <div className={styles.searchHeroBox}>
          <SearchIcon className={styles.muted} />
          <input
            type="search"
            aria-label="Search tasks and events"
            placeholder="Search tasks and events..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className={styles.searchHeroInput}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setDebouncedSearch("");
              }}
              className={styles.secondaryButton}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {authMessage && (
        <div role="alert" className={styles.alert}>
          {authMessage}
        </div>
      )}

      {(activeView === "dashboard" || showUnifiedSearch) && (tasksError || eventsError) && (
        <div role="alert" className={styles.alert}>
          {tasksError ?? eventsError}
        </div>
      )}

      {showUnifiedSearch ? (
        <section aria-label="Unified search results" className={styles.searchSectionGroup}>
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>
              Search results for &ldquo;{debouncedSearch}&rdquo; ({tasks.length}{" "}
              {tasks.length === 1 ? "task" : "tasks"} · {matchingEvents.length}{" "}
              {matchingEvents.length === 1 ? "event" : "events"})
            </h3>
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setDebouncedSearch("");
              }}
              className={styles.linkButton}
            >
              Clear search
            </button>
          </div>

          <div className={styles.searchSectionBlock} aria-label="Matching tasks">
            <div className={styles.row} style={{ alignItems: "center", gap: "0.45rem" }}>
              <TaskIcon className={styles.iconTask} width={17} height={17} />
              <strong style={{ color: "#f8fafc" }}>Tasks ({tasks.length})</strong>
            </div>
            {tasks.length === 0 ? (
              <p className={styles.muted} style={{ margin: 0 }}>
                No matching tasks found.
              </p>
            ) : (
              <ul className={styles.list}>
                {tasks.map((task) => (
                  <li key={task.id} className={styles.listItem}>
                    <div className={styles.itemMain}>
                      <input
                        type="checkbox"
                        checked={task.completed}
                        onChange={() => void handleToggleTask(task.id)}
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
                        onClick={() => {
                          setDrawerError(null);
                          setDrawer({ kind: "view-task", taskId: task.id });
                        }}
                        aria-label={`View task ${task.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EyeIcon />
                        <span>View</span>
                      </button>
                      {user.role === "Admin" && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(task.id)}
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
                        onClick={() => {
                          setDrawerError(null);
                          setDrawer({ kind: "view-event", eventId: evt.id });
                        }}
                        aria-label={`View event ${evt.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EyeIcon />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerError(null);
                          setDrawer({ kind: "edit-event", eventId: evt.id });
                        }}
                        aria-label={`Edit event ${evt.title}`}
                        className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                      >
                        <EditIcon />
                        <span>Edit</span>
                      </button>
                      {user.role === "Admin" && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteEvent(evt.id)}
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
      ) : activeView === "dashboard" ? (
        <DashboardView
          tasks={statsSource}
          events={events}
          loadingTasks={tasksLoading}
          loadingEvents={eventsLoading}
          onCreateTask={openCreateTaskDrawer}
          onViewTask={(task) => {
            setDrawerError(null);
            setDrawer({ kind: "view-task", taskId: task.id });
          }}
          onToggleTask={(id) => void handleToggleTask(id)}
          onSelectPriorityTasks={(priority) => {
            setPriorityFilter(priority);
            setActiveView("tasks");
          }}
          onCreateEvent={openCreateEventDrawer}
          onViewEvent={(evt) => {
            setDrawerError(null);
            setDrawer({ kind: "view-event", eventId: evt.id });
          }}
          onEditEvent={(evt) => {
            setDrawerError(null);
            setDrawer({ kind: "edit-event", eventId: evt.id });
          }}
          onNavigateView={(view) => setActiveView(view)}
        />
      ) : activeView === "tasks" ? (
        <TodoPanel
          tasks={tasks}
          statsSource={statsSource}
          loading={tasksLoading}
          error={tasksError}
          feedback={taskFeedback}
          userRole={user.role}
          hasSearchQuery={Boolean(debouncedSearch)}
          priorityFilter={priorityFilter}
          includeCompleted={includeCompleted}
          statusFilter={statusFilter}
          onPriorityFilterChange={setPriorityFilter}
          onIncludeCompletedChange={setIncludeCompleted}
          onStatusFilterChange={setStatusFilter}
          onClearFilters={() => {
            setSearchInput("");
            setDebouncedSearch("");
            setPriorityFilter(TaskPriority.UNSPECIFIED);
            setIncludeCompleted(true);
            setStatusFilter("all");
          }}
          onDismissFeedback={() => setTaskFeedback(null)}
          onOpenCreate={openCreateTaskDrawer}
          onOpenView={(task) => {
            setDrawerError(null);
            setDrawer({ kind: "view-task", taskId: task.id });
          }}
          onToggleTask={(id) => void handleToggleTask(id)}
          onArchiveTask={(id) => void handleArchiveTask(id, true)}
          onDeleteTask={(id) => void handleDeleteTask(id)}
          onOpenArchive={() => openArchiveView("tasks")}
          onSwitchToSchedule={() => setActiveView("schedule")}
        />
      ) : activeView === "schedule" ? (
        <SchedulePanel
          events={matchingEvents}
          allEvents={events}
          loading={eventsLoading}
          error={eventsError}
          feedback={eventFeedback}
          userRole={user.role}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onDismissFeedback={() => setEventFeedback(null)}
          onOpenCreate={openCreateEventDrawer}
          onOpenView={(evt) => {
            setDrawerError(null);
            setDrawer({ kind: "view-event", eventId: evt.id });
          }}
          onOpenEdit={(evt) => {
            setDrawerError(null);
            setDrawer({ kind: "edit-event", eventId: evt.id });
          }}
          onArchiveEvent={(id) => void handleArchiveEvent(id, true)}
          onDeleteEvent={(id) => void handleDeleteEvent(id)}
          onOpenArchive={() => openArchiveView("schedule")}
          onSwitchToTasks={() => setActiveView("tasks")}
        />
      ) : activeView === "archive" ? (
        <ArchivePanel
          archivedTasks={archivedTasks}
          archivedEvents={archivedEvents}
          loading={archiveLoading}
          error={archiveError}
          feedback={archiveFeedback}
          userRole={user.role}
          windowPreset={archiveWindow}
          windowLabel={computeArchiveBounds(archiveWindow).label}
          onWindowChange={(nextPreset) => {
            setArchiveWindow(nextPreset);
            void fetchArchiveHistory(nextPreset);
          }}
          onDismissFeedback={() => setArchiveFeedback(null)}
          onRestoreTask={(id) => void handleArchiveTask(id, false)}
          onRestoreEvent={(id) => void handleArchiveEvent(id, false)}
          onViewTask={(task) => {
            setDrawerError(null);
            setDrawer({ kind: "view-task", taskId: task.id });
          }}
          onViewEvent={(evt) => {
            setDrawerError(null);
            setDrawer({ kind: "view-event", eventId: evt.id });
          }}
          onDeleteTask={(id) => void handleDeleteTask(id)}
          onDeleteEvent={(id) => void handleDeleteEvent(id)}
          onBack={() => setActiveView(returnFromArchiveView)}
        />
      ) : (
        <ProfilePanel
          user={user}
          preferences={profilePrefs ?? loadUserProfilePreferences(user.username)}
          totalTasks={totalStatsCount}
          completedTasks={completedStatsCount}
          totalEvents={events.length}
          onSavePreferences={handleSavePreferences}
          onOpenArchive={() => openArchiveView("profile")}
          onSignOut={() => void handleSignOut()}
        />
      )}

      <Drawer
        open={drawer.kind !== "closed"}
        title={drawerMeta.title}
        subtitle={drawerMeta.subtitle}
        icon={drawerMeta.icon}
        onClose={() => {
          setDrawerError(null);
          setDrawer({ kind: "closed" });
        }}
      >
        {(drawer.kind === "create-task" || drawer.kind === "create-event") && drawer.switchable && (
          <div className={styles.chipGroup} aria-label="Quick create type" style={{ marginBottom: 0 }}>
            <button
              type="button"
              aria-pressed={drawer.kind === "create-task"}
              onClick={() => {
                setDrawerError(null);
                setDrawer({
                  kind: "create-task",
                  presetPriority: profilePrefs?.defaultTaskPriority ?? TaskPriority.MEDIUM,
                  switchable: true,
                });
              }}
              className={`${styles.chip} ${styles.inlineIconButton} ${drawer.kind === "create-task" ? styles.chipActive : ""}`}
            >
              <TaskIcon width={14} height={14} />
              <span>Task</span>
            </button>
            <button
              type="button"
              aria-pressed={drawer.kind === "create-event"}
              onClick={() => {
                setDrawerError(null);
                setDrawer({ kind: "create-event", switchable: true });
              }}
              className={`${styles.chip} ${styles.inlineIconButton} ${drawer.kind === "create-event" ? styles.chipActive : ""}`}
            >
              <EventIcon width={14} height={14} />
              <span>Event</span>
            </button>
          </div>
        )}
        {drawer.kind === "create-task" && (
          <TaskCreateForm
            key={`create-task-${drawer.presetPriority}`}
            initialPriority={drawer.presetPriority}
            submitting={drawerSubmitting}
            error={drawerError}
            onSubmit={handleCreateTask}
            onCancel={() => {
              setDrawerError(null);
              setDrawer({ kind: "closed" });
            }}
          />
        )}
        {drawer.kind === "view-task" && activeTaskInDrawer && (
          <TaskDetailView
            task={activeTaskInDrawer}
            userRole={user.role}
            onToggle={(id) => void handleToggleTask(id)}
            onArchiveToggle={(id, archived) => void handleArchiveTask(id, archived)}
            onDelete={(id) => void handleDeleteTask(id)}
          />
        )}
        {drawer.kind === "create-event" && (
          <EventForm
            key={`create-event-${selectedDay ?? "default"}`}
            selectedDay={selectedDay}
            defaultDurationMinutes={profilePrefs?.defaultEventDurationMinutes ?? 60}
            submitting={drawerSubmitting}
            error={drawerError}
            onSubmit={handleSaveEvent}
            onCancel={() => {
              setDrawerError(null);
              setDrawer({ kind: "closed" });
            }}
          />
        )}
        {drawer.kind === "edit-event" && activeEventInDrawer && (
          <EventForm
            key={`edit-event-${activeEventInDrawer.id}`}
            initialEvent={activeEventInDrawer}
            defaultDurationMinutes={profilePrefs?.defaultEventDurationMinutes ?? 60}
            submitting={drawerSubmitting}
            error={drawerError}
            onSubmit={handleSaveEvent}
            onCancel={() => {
              setDrawerError(null);
              setDrawer({ kind: "closed" });
            }}
          />
        )}
        {drawer.kind === "view-event" && activeEventInDrawer && (
          <EventDetailView
            event={activeEventInDrawer}
            userRole={user.role}
            onEdit={(evt) => {
              setDrawerError(null);
              setDrawer({ kind: "edit-event", eventId: evt.id });
            }}
            onArchiveToggle={(id, archived) => void handleArchiveEvent(id, archived)}
            onDelete={(id) => void handleDeleteEvent(id)}
          />
        )}
      </Drawer>
    </section>
  );
}
