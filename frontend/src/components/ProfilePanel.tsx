"use client";

import { useState, type FormEvent } from "react";
import { TaskPriority } from "@/gen/tasks/v1/tasks_pb";
import type { AuthUser } from "@/lib/authClient";
import {
  getDefaultProfilePreferences,
  type NavView,
  type UserProfilePreferences,
} from "@/lib/profilePreferences";
import { Drawer } from "./Drawer";
import { DashboardIcon, HistoryIcon, UserIcon } from "./Icons";
import styles from "./Workspace.module.css";

interface ProfilePanelProps {
  user: AuthUser;
  preferences: UserProfilePreferences;
  totalTasks: number;
  completedTasks: number;
  totalEvents: number;
  onSavePreferences: (next: UserProfilePreferences) => void;
  onOpenArchive: () => void;
  onSignOut: () => void;
}

export function ProfilePanel({
  user,
  preferences,
  totalTasks,
  completedTasks,
  totalEvents,
  onSavePreferences,
  onOpenArchive,
  onSignOut,
}: ProfilePanelProps) {
  const [displayName, setDisplayName] = useState(preferences.displayName);
  const [jobTitle, setJobTitle] = useState(preferences.jobTitle);
  const [defaultView, setDefaultView] = useState<NavView>(preferences.defaultView);
  const [defaultTaskPriority, setDefaultTaskPriority] = useState<TaskPriority>(
    preferences.defaultTaskPriority
  );
  const [defaultEventDurationMinutes, setDefaultEventDurationMinutes] = useState<30 | 60 | 90>(
    preferences.defaultEventDurationMinutes
  );
  const [defaultIncludeCompleted, setDefaultIncludeCompleted] = useState<boolean>(
    preferences.defaultIncludeCompleted
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextPrefs: UserProfilePreferences = {
      displayName: displayName.trim() || user.username,
      jobTitle: jobTitle.trim(),
      defaultView,
      defaultTaskPriority,
      defaultEventDurationMinutes,
      defaultIncludeCompleted,
    };
    onSavePreferences(nextPrefs);
    setDisplayName(nextPrefs.displayName);
    setJobTitle(nextPrefs.jobTitle);
    setSavedNotice("Profile preferences saved.");
  };

  const handleReset = () => {
    const defaults = getDefaultProfilePreferences(user.username);
    setDisplayName(defaults.displayName);
    setJobTitle(defaults.jobTitle);
    setDefaultView(defaults.defaultView);
    setDefaultTaskPriority(defaults.defaultTaskPriority);
    setDefaultEventDurationMinutes(defaults.defaultEventDurationMinutes);
    setDefaultIncludeCompleted(defaults.defaultIncludeCompleted);
    onSavePreferences(defaults);
    setSavedNotice("Profile reset to defaults.");
  };

  const completionRate =
    totalTasks > 0 ? `${Math.round((completedTasks / totalTasks) * 100)}%` : "0%";

  return (
    <div aria-label="Profile management" className={styles.profileGrid}>
      <div className={styles.sectionHeader} style={{ marginBottom: 0 }}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <UserIcon className={styles.iconTask} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Profile & Workspace Settings</h3>
        </div>
        <div className={styles.row} style={{ alignItems: "center" }}>
          <button
            type="button"
            onClick={onOpenArchive}
            className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
          >
            <HistoryIcon />
            <span>Archive History</span>
          </button>
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className={styles.secondaryButton}
          >
            About & Activity
          </button>
          <button type="button" onClick={onSignOut} className={styles.dangerButton}>
            Sign Out
          </button>
        </div>
      </div>

      {savedNotice && (
        <div role="status" className={styles.toast}>
          <span>{savedNotice}</span>
          <button
            type="button"
            onClick={() => setSavedNotice(null)}
            aria-label="Dismiss profile notification"
            className={styles.secondaryButton}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className={styles.profileCard}>
        <div className={styles.detailGrid}>
          <div>
            <span className={styles.detailLabel}>Account Username</span>
            <span className={styles.detailValue}>{user.username}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>Assigned Role</span>
            <span className={styles.detailValue}>{user.role}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>Authentication</span>
            <span className={styles.detailValue}>HttpOnly Cookie (`tasks_auth`)</span>
          </div>
          <div>
            <span className={styles.detailLabel}>Activity Summary</span>
            <span className={styles.detailValue}>
              {totalTasks} tasks ({completionRate} done) · {totalEvents} events
            </span>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className={`${styles.profileCard} ${styles.formGrid}`}>
        <div className={styles.twoCol}>
          <label className={styles.label}>
            Display name
            <input
              type="text"
              aria-label="Display name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={user.username}
              className={styles.input}
            />
          </label>
          <label className={styles.label}>
            Role / focus title
            <input
              type="text"
              aria-label="Role or focus title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="e.g., Principal Platform Engineer"
              className={styles.input}
            />
          </label>
        </div>

        <div className={styles.twoCol}>
          <label className={styles.label}>
            Default landing view
            <select
              aria-label="Default landing view"
              value={defaultView}
              onChange={(e) => setDefaultView(e.target.value as NavView)}
              className={styles.input}
            >
              <option value="dashboard">Dashboard</option>
              <option value="tasks">Tasks</option>
              <option value="schedule">Events</option>
              <option value="profile">Profile</option>
            </select>
          </label>

          <label className={styles.label}>
            Default task priority
            <select
              aria-label="Default task priority"
              value={defaultTaskPriority}
              onChange={(e) => setDefaultTaskPriority(Number(e.target.value) as TaskPriority)}
              className={styles.input}
            >
              <option value={TaskPriority.HIGH}>High</option>
              <option value={TaskPriority.MEDIUM}>Medium</option>
              <option value={TaskPriority.LOW}>Low</option>
            </select>
          </label>
        </div>

        <div className={styles.twoCol}>
          <label className={styles.label}>
            Default event duration
            <select
              aria-label="Default event duration"
              value={defaultEventDurationMinutes}
              onChange={(e) =>
                setDefaultEventDurationMinutes(Number(e.target.value) as 30 | 60 | 90)
              }
              className={styles.input}
            >
              <option value={30}>30 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={90}>90 minutes</option>
            </select>
          </label>

          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "0.45rem" }}>
            <label className={styles.inlineLabel}>
              <input
                type="checkbox"
                checked={defaultIncludeCompleted}
                onChange={(e) => setDefaultIncludeCompleted(e.target.checked)}
              />
              Show completed tasks by default
            </label>
          </div>
        </div>

        <div className={styles.row} style={{ justifyContent: "flex-end" }}>
          <button type="button" onClick={handleReset} className={styles.secondaryButton}>
            Reset Defaults
          </button>
          <button type="submit" className={styles.primaryButton}>
            Save Profile
          </button>
        </div>
      </form>

      <div className={styles.profileCard}>
        <strong style={{ color: "#f8fafc", fontSize: "0.9375rem" }}>
          Role Capabilities ({user.role})
        </strong>
        <ul className={styles.permissionList}>
          <li>• Create, search, toggle, and view tasks and scheduled events via gRPC-Web.</li>
          <li>• Reschedule or update owned events and inspect Swagger / OpenAPI contracts.</li>
          <li>
            {user.role === "Admin"
              ? "• Admin privilege active: full visibility across workspace records and Delete authorization."
              : "• Member scope active: isolated to your own records (Delete requires Admin role)."}
          </li>
        </ul>
      </div>

      <Drawer
        open={aboutOpen}
        title="About Nudge"
        subtitle="Codename: task-event-manager-flow"
        icon={<DashboardIcon className={styles.iconTask} width={20} height={20} />}
        onClose={() => setAboutOpen(false)}
      >
        <div className={styles.viewCard}>
          <p className={styles.muted} style={{ margin: 0 }}>
            Plan To-Dos, track daily progress, and manage scheduled events with zero-drift Protobuf contracts.
          </p>

          <div className={styles.detailGrid}>
            <div>
              <span className={styles.detailLabel}>Application</span>
              <span className={styles.detailValue}>Nudge</span>
            </div>
            <div>
              <span className={styles.detailLabel}>Codename</span>
              <span className={styles.detailValue}>task-event-manager-flow</span>
            </div>
            <div>
              <span className={styles.detailLabel}>Frontend & Transport</span>
              <span className={styles.detailValue}>Next.js 16 · Connect gRPC-Web</span>
            </div>
            <div>
              <span className={styles.detailLabel}>Backend & Gateway</span>
              <span className={styles.detailValue}>.NET 10 gRPC · Envoy Gateway</span>
            </div>
            <div>
              <span className={styles.detailLabel}>Tasks Tracked</span>
              <span className={styles.detailValue}>
                {totalTasks} ({completionRate} complete)
              </span>
            </div>
            <div>
              <span className={styles.detailLabel}>Scheduled Events</span>
              <span className={styles.detailValue}>{totalEvents}</span>
            </div>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
