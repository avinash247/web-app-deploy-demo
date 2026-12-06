import { TaskPriority } from "@/gen/tasks/v1/tasks_pb";

export type NavView = "dashboard" | "tasks" | "schedule" | "profile";

export interface UserProfilePreferences {
  displayName: string;
  jobTitle: string;
  defaultView: NavView;
  defaultTaskPriority: TaskPriority;
  defaultEventDurationMinutes: 30 | 60 | 90;
  defaultIncludeCompleted: boolean;
}

export function getDefaultProfilePreferences(username: string): UserProfilePreferences {
  return {
    displayName: username,
    jobTitle: "",
    defaultView: "dashboard",
    defaultTaskPriority: TaskPriority.MEDIUM,
    defaultEventDurationMinutes: 60,
    defaultIncludeCompleted: true,
  };
}

function getStorageKey(username: string): string {
  return `tasks_profile:${username}`;
}

export function loadUserProfilePreferences(username: string): UserProfilePreferences {
  const fallback = getDefaultProfilePreferences(username);
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(getStorageKey(username));
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<UserProfilePreferences>;
    return {
      displayName: typeof parsed.displayName === "string" && parsed.displayName.trim() ? parsed.displayName : fallback.displayName,
      jobTitle: typeof parsed.jobTitle === "string" ? parsed.jobTitle : "",
      defaultView:
        parsed.defaultView === "dashboard" ||
        parsed.defaultView === "tasks" ||
        parsed.defaultView === "schedule" ||
        parsed.defaultView === "profile"
          ? parsed.defaultView
          : "dashboard",
      defaultTaskPriority:
        parsed.defaultTaskPriority === TaskPriority.LOW ||
        parsed.defaultTaskPriority === TaskPriority.MEDIUM ||
        parsed.defaultTaskPriority === TaskPriority.HIGH
          ? parsed.defaultTaskPriority
          : TaskPriority.MEDIUM,
      defaultEventDurationMinutes:
        parsed.defaultEventDurationMinutes === 30 ||
        parsed.defaultEventDurationMinutes === 60 ||
        parsed.defaultEventDurationMinutes === 90
          ? parsed.defaultEventDurationMinutes
          : 60,
      defaultIncludeCompleted:
        typeof parsed.defaultIncludeCompleted === "boolean" ? parsed.defaultIncludeCompleted : true,
    };
  } catch {
    return fallback;
  }
}

export function saveUserProfilePreferences(
  username: string,
  prefs: UserProfilePreferences
): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(getStorageKey(username), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}
