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

export function TaskBoard({ client, eventClient }: TaskBoardProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"tasks" | "schedule">("tasks");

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

  return (
    <section aria-label="Task board" className={styles.card}>
      <div className={styles.headerBar}>
        <span className={styles.userText}>
          Signed in as <strong>{user.username}</strong> ({user.role})
        </span>
        <button type="button" onClick={() => void handleSignOut()} className={styles.secondaryButton}>
          Sign Out
        </button>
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
        <SchedulePanel user={user} client={eventClient} onSessionExpired={handleSessionExpired} />
      ) : (
        <TodoPanel user={user} client={client} onSessionExpired={handleSessionExpired} />
      )}
    </section>
  );
}
