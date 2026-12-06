"use client";

import { useCallback, useEffect, useState } from "react";
import { getCurrentUser, logoutSession, type AuthUser } from "@/lib/authClient";
import { getErrorMessage } from "@/lib/errorUtils";
import type { EventServiceClient, TaskServiceClient } from "@/lib/grpcClient";
import { SchedulePanel } from "./SchedulePanel";
import { SignInForm } from "./SignInForm";
import { TodoPanel } from "./TodoPanel";
import styles from "./Workspace.module.css";

interface TaskBoardProps {
  client?: TaskServiceClient;
  eventClient?: EventServiceClient;
}

export interface WorkspaceTaskStats {
  total: number;
  completed: number;
}

export function TaskBoard({ client, eventClient }: TaskBoardProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"tasks" | "schedule">("tasks");
  const [taskStats, setTaskStats] = useState<WorkspaceTaskStats>({ total: 0, completed: 0 });
  const [, setScheduledCount] = useState<number>(0);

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
      setScheduledCount(0);
    } catch (err) {
      setAuthMessage(getErrorMessage(err, "Failed to sign out"));
    }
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

      {authMessage && (
        <div role="alert" className={styles.alert}>
          {authMessage}
        </div>
      )}

      <div role="tablist" aria-label="Workspace views" className={styles.tabBar}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "tasks"}
          onClick={() => setActiveTab("tasks")}
          className={`${styles.tab} ${activeTab === "tasks" ? styles.tabActive : ""}`}
        >
          To-Do Tasks
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "schedule"}
          onClick={() => setActiveTab("schedule")}
          className={`${styles.tab} ${activeTab === "schedule" ? styles.tabActive : ""}`}
        >
          Schedule & Events
        </button>
      </div>

      {activeTab === "schedule" ? (
        <SchedulePanel
          user={user}
          client={eventClient}
          onSessionExpired={handleSessionExpired}
          onEventsCountChange={setScheduledCount}
          onSwitchToTasks={() => setActiveTab("tasks")}
        />
      ) : (
        <TodoPanel
          user={user}
          client={client}
          onSessionExpired={handleSessionExpired}
          onStatsChange={setTaskStats}
          onSwitchToSchedule={() => setActiveTab("schedule")}
        />
      )}
    </section>
  );
}
