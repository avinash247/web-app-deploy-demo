"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import {
  ArchiveIcon,
  EditIcon,
  EventIcon,
  EyeIcon,
  HistoryIcon,
  PinIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from "./Icons";
import styles from "./Workspace.module.css";

function toIsoUtc(localValue: string): string {
  if (!localValue) {
    return "";
  }
  const parsed = new Date(localValue);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toLocalDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getDefaultWindow(durationMinutes: number, selectedDay?: string | null): { start: string; end: string } {
  if (selectedDay) {
    const start = new Date(`${selectedDay}T09:00`);
    const end = new Date(start.getTime() + durationMinutes * 60000);
    return { start: toLocalInputValue(start), end: toLocalInputValue(end) };
  }
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + durationMinutes * 60000);
  return { start: toLocalInputValue(start), end: toLocalInputValue(end) };
}

function buildWeekStrip(): Array<{ key: string; dayNum: string; weekday: string }> {
  const result: Array<{ key: string; dayNum: string; weekday: string }> = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  for (let i = 0; i < 7; i++) {
    const day = new Date(base);
    day.setDate(base.getDate() + i);
    result.push({
      key: toLocalDayKey(day),
      dayNum: String(day.getDate()),
      weekday: day.toLocaleDateString(undefined, { weekday: "short" }),
    });
  }
  return result;
}

export function formatEventDuration(startIso: string, endIso: string): string {
  const diffMin = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000);
  if (Number.isNaN(diffMin) || diffMin <= 0) {
    return "";
  }
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours > 0 && mins > 0) {
    return `${hours}h ${mins}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${mins}m`;
}

export function eventMatchesSearch(evt: EventItem, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return (
    evt.title.toLowerCase().includes(normalized) ||
    evt.location.toLowerCase().includes(normalized) ||
    evt.description.toLowerCase().includes(normalized)
  );
}

interface SchedulePanelProps {
  events: EventItem[];
  allEvents: EventItem[];
  loading: boolean;
  error: string | null;
  feedback: string | null;
  userRole: string;
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  onDismissFeedback: () => void;
  onOpenCreate: () => void;
  onOpenView: (evt: EventItem) => void;
  onOpenEdit: (evt: EventItem) => void;
  onArchiveEvent: (id: string) => void;
  onDeleteEvent: (id: string) => void;
  onOpenArchive: () => void;
  onSwitchToTasks: () => void;
}

type EventScopeFilter = "all" | "upcoming" | "past";

export function SchedulePanel({
  events,
  allEvents,
  loading,
  error,
  feedback,
  userRole,
  selectedDay,
  onSelectDay,
  onDismissFeedback,
  onOpenCreate,
  onOpenView,
  onOpenEdit,
  onArchiveEvent,
  onDeleteEvent,
  onOpenArchive,
  onSwitchToTasks,
}: SchedulePanelProps) {
  const weekDays = useMemo(() => buildWeekStrip(), []);
  const [scope, setScope] = useState<EventScopeFilter>("all");
  const [nowMs] = useState<number>(() => Date.now());
  const todayKey = useMemo(() => toLocalDayKey(new Date(nowMs)), [nowMs]);

  const scopedEvents = events
    .filter((evt) => !selectedDay || toLocalDayKey(new Date(evt.startAtUtc)) === selectedDay)
    .filter((evt) => {
      const endMs = new Date(evt.endAtUtc).getTime();
      if (scope === "upcoming") {
        return endMs >= nowMs;
      }
      if (scope === "past") {
        return endMs < nowMs;
      }
      return true;
    })
    .sort((a, b) => new Date(a.startAtUtc).getTime() - new Date(b.startAtUtc).getTime());

  const groupedByDay = useMemo(() => {
    const groups: Array<{ dayKey: string; label: string; items: EventItem[] }> = [];
    for (const evt of scopedEvents) {
      const startDate = new Date(evt.startAtUtc);
      const dayKey = toLocalDayKey(startDate);
      const dayLabel =
        dayKey === todayKey
          ? `Today · ${startDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`
          : startDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const existing = groups.find((g) => g.dayKey === dayKey);
      if (existing) {
        existing.items.push(evt);
      } else {
        groups.push({ dayKey, label: dayLabel, items: [evt] });
      }
    }
    return groups;
  }, [scopedEvents, todayKey]);

  return (
    <div aria-label="Schedule and events">
      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <EventIcon className={styles.iconEvent} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Weekly Schedule</h3>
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
          <button type="button" onClick={onSwitchToTasks} className={styles.linkButton}>
            ← Back to tasks
          </button>
          <button
            type="button"
            onClick={onOpenCreate}
            className={`${styles.primaryButton} ${styles.inlineIconButton}`}
          >
            <PlusIcon />
            <span>New Event</span>
          </button>
        </div>
      </div>

      <div className={styles.weekStrip} aria-label="Schedule day filter">
        <button
          type="button"
          aria-pressed={selectedDay === null}
          onClick={() => onSelectDay(null)}
          className={`${styles.dayPill} ${selectedDay === null ? styles.dayPillActive : ""}`}
        >
          <span className={styles.dayName}>View</span>
          <span className={styles.dayNumber}>All</span>
        </button>
        {weekDays.map((day, idx) => {
          const dayCount = allEvents.filter(
            (evt) => toLocalDayKey(new Date(evt.startAtUtc)) === day.key
          ).length;
          const isActive = selectedDay === day.key;
          return (
            <button
              key={day.key}
              type="button"
              aria-pressed={isActive}
              aria-label={`Filter schedule ${day.weekday} ${day.dayNum}`}
              onClick={() => onSelectDay(isActive ? null : day.key)}
              className={`${styles.dayPill} ${isActive ? styles.dayPillActive : ""}`}
            >
              <span className={styles.dayName}>{idx === 0 ? "Today" : day.weekday}</span>
              <span className={styles.dayNumber}>{day.dayNum}</span>
              {dayCount > 0 && <span className={styles.dayDot} aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <div className={styles.chipGroup} aria-label="Schedule scope filters">
        <button
          type="button"
          aria-pressed={scope === "all"}
          onClick={() => setScope("all")}
          className={`${styles.chip} ${scope === "all" ? styles.chipActive : ""}`}
        >
          All Events
        </button>
        <button
          type="button"
          aria-pressed={scope === "upcoming"}
          onClick={() => setScope("upcoming")}
          className={`${styles.chip} ${scope === "upcoming" ? styles.chipActive : ""}`}
        >
          Upcoming
        </button>
        <button
          type="button"
          aria-pressed={scope === "past"}
          onClick={() => setScope("past")}
          className={`${styles.chip} ${scope === "past" ? styles.chipActive : ""}`}
        >
          Past
        </button>
      </div>

      {feedback && (
        <div role="status" className={styles.toast}>
          <span>{feedback}</span>
          <button
            type="button"
            onClick={onDismissFeedback}
            aria-label="Dismiss schedule notification"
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

      <div className={styles.toolbar}>
        <span className={styles.muted}>
          {scopedEvents.length} {scopedEvents.length === 1 ? "scheduled event" : "scheduled events"}
        </span>
      </div>

      {loading ? (
        <p className={styles.muted}>Loading events...</p>
      ) : scopedEvents.length === 0 ? (
        selectedDay || scope !== "all" ? (
          <div className={styles.emptyState}>
            <p className={styles.muted} style={{ margin: 0 }}>
              {selectedDay
                ? `No events scheduled for ${selectedDay}.`
                : "No events match this schedule filter."}
            </p>
            <button
              type="button"
              onClick={() => {
                onSelectDay(null);
                setScope("all");
              }}
              className={styles.secondaryButton}
            >
              Show all dates
            </button>
          </div>
        ) : (
          <p className={styles.muted}>No events scheduled yet. Use New Event above to schedule one!</p>
        )
      ) : (
        <div style={{ display: "grid", gap: "0.75rem" }}>
          {groupedByDay.map((group) => (
            <div key={group.dayKey}>
              <h4 className={styles.dayGroupHeader}>{group.label}</h4>
              <ul className={styles.list}>
                {group.items.map((evt) => {
                  const startDate = new Date(evt.startAtUtc);
                  const endDate = new Date(evt.endAtUtc);
                  const startMs = startDate.getTime();
                  const endMs = endDate.getTime();
                  const statusLabel =
                    nowMs >= startMs && nowMs <= endMs
                      ? "Live Now"
                      : startMs > nowMs
                        ? "Upcoming"
                        : "Ended";
                  const statusBadgeClass =
                    statusLabel === "Live Now"
                      ? styles.badgeLive
                      : statusLabel === "Upcoming"
                        ? styles.badgeUpcoming
                        : styles.badgeNeutral;
                  const timeLabel = startDate.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const duration = formatEventDuration(evt.startAtUtc, evt.endAtUtc);

                  return (
                    <li key={evt.id} className={styles.timelineRow}>
                      <div className={styles.timelineTime}>{timeLabel}</div>
                      <div className={styles.timelineCard}>
                        <div style={{ display: "grid", gap: "0.3rem", flex: "1 1 220px", minWidth: 0 }}>
                          <div className={styles.itemMetaRow}>
                            <EventIcon className={styles.iconEvent} width={15} height={15} />
                            <strong className={styles.titleActive}>{evt.title}</strong>
                            <span className={`${styles.badge} ${statusBadgeClass}`}>{statusLabel}</span>
                            {duration && (
                              <span className={`${styles.badge} ${styles.badgeNeutral}`}>{duration}</span>
                            )}
                          </div>
                          <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                            {startDate.toLocaleString()} – {endDate.toLocaleString()}
                          </span>
                          {evt.location && (
                            <span
                              className={styles.muted}
                              style={{ fontSize: "0.8125rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
                            >
                              <PinIcon />
                              <span>{evt.location}</span>
                            </span>
                          )}
                          {evt.description && (
                            <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                              {evt.description}
                            </span>
                          )}
                        </div>
                        <div className={styles.row} style={{ gap: "0.45rem" }}>
                          <button
                            type="button"
                            onClick={() => onOpenView(evt)}
                            aria-label={`View event ${evt.title}`}
                            className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                          >
                            <EyeIcon />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEdit(evt)}
                            aria-label={`Edit event ${evt.title}`}
                            className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                          >
                            <EditIcon />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onArchiveEvent(evt.id)}
                            aria-label={`Archive event ${evt.title}`}
                            className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                          >
                            <ArchiveIcon />
                            <span>Archive</span>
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
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface EventFormProps {
  initialEvent?: EventItem | null;
  selectedDay?: string | null;
  defaultDurationMinutes: number;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: {
    id?: string;
    title: string;
    description: string;
    location: string;
    startAtUtc: string;
    endAtUtc: string;
  }) => Promise<void>;
  onCancel: () => void;
}

export function EventForm({
  initialEvent = null,
  selectedDay = null,
  defaultDurationMinutes,
  submitting,
  error,
  onSubmit,
  onCancel,
}: EventFormProps) {
  const defaults = useMemo(
    () => getDefaultWindow(defaultDurationMinutes, selectedDay),
    [defaultDurationMinutes, selectedDay]
  );

  const [title, setTitle] = useState(initialEvent?.title ?? "");
  const [location, setLocation] = useState(initialEvent?.location ?? "");
  const [description, setDescription] = useState(initialEvent?.description ?? "");
  const [startLocal, setStartLocal] = useState(
    initialEvent ? toLocalInputValue(new Date(initialEvent.startAtUtc)) : defaults.start
  );
  const [endLocal, setEndLocal] = useState(
    initialEvent ? toLocalInputValue(new Date(initialEvent.endAtUtc)) : defaults.end
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const isEditing = Boolean(initialEvent);

  const applyDurationPreset = (minutes: number) => {
    const startDate = startLocal ? new Date(startLocal) : new Date();
    if (Number.isNaN(startDate.getTime())) {
      return;
    }
    const endDate = new Date(startDate.getTime() + minutes * 60000);
    setEndLocal(toLocalInputValue(endDate));
  };

  const applyTomorrowMorning = () => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(9, 0, 0, 0);
    const end = new Date(start.getTime() + defaultDurationMinutes * 60000);
    setStartLocal(toLocalInputValue(start));
    setEndLocal(toLocalInputValue(end));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setLocalError("Please enter an event title.");
      return;
    }
    const startAtUtc = toIsoUtc(startLocal);
    const endAtUtc = toIsoUtc(endLocal);
    if (!startAtUtc || !endAtUtc) {
      setLocalError("Please select valid start and end times.");
      return;
    }

    setLocalError(null);
    await onSubmit({
      id: initialEvent?.id,
      title: trimmed,
      description: description.trim(),
      location: location.trim(),
      startAtUtc,
      endAtUtc,
    });
  };

  const activeError = localError ?? error;

  return (
    <form onSubmit={handleSubmit} className={styles.formGrid}>
      {activeError && (
        <div role="alert" className={styles.alert} style={{ marginBottom: 0 }}>
          {activeError}
        </div>
      )}

      <div className={styles.twoCol}>
        <label className={styles.label}>
          Event title
          <input
            type="text"
            aria-label="Event title"
            placeholder="Event title (e.g., Release Review)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
        </label>
        <label className={styles.label}>
          Location
          <input
            type="text"
            aria-label="Event location"
            placeholder="Location (e.g., Room 4A / Teams)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
        </label>
      </div>

      <div className={styles.twoCol}>
        <label className={styles.label}>
          Start time
          <input
            type="datetime-local"
            aria-label="Start time"
            value={startLocal}
            onChange={(e) => setStartLocal(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
        </label>
        <label className={styles.label}>
          End time
          <input
            type="datetime-local"
            aria-label="End time"
            value={endLocal}
            onChange={(e) => setEndLocal(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
        </label>
      </div>

      <div className={styles.row} style={{ alignItems: "center" }}>
        <span className={styles.muted} style={{ fontSize: "0.78rem" }}>
          Quick slots:
        </span>
        <button type="button" onClick={() => applyDurationPreset(30)} className={styles.chip}>
          30m
        </button>
        <button type="button" onClick={() => applyDurationPreset(60)} className={styles.chip}>
          1h
        </button>
        <button type="button" onClick={applyTomorrowMorning} className={styles.chip}>
          Tomorrow 9 AM
        </button>
      </div>

      <label className={styles.label}>
        Agenda / notes
        <input
          type="text"
          aria-label="Event description"
          placeholder="Agenda / notes (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
          className={styles.input}
        />
      </label>

      <div className={styles.row} style={{ justifyContent: "flex-end", marginTop: "0.5rem" }}>
        <button type="button" onClick={onCancel} className={styles.secondaryButton}>
          Cancel
        </button>
        <button type="submit" disabled={submitting} className={styles.primaryButton}>
          {submitting
            ? isEditing
              ? "Saving..."
              : "Scheduling..."
            : isEditing
              ? "Save Event"
              : "Schedule Event"}
        </button>
      </div>
    </form>
  );
}

interface EventDetailViewProps {
  event: EventItem;
  userRole: string;
  onEdit: (evt: EventItem) => void;
  onArchiveToggle: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
}

export function EventDetailView({
  event,
  userRole,
  onEdit,
  onArchiveToggle,
  onDelete,
}: EventDetailViewProps) {
  const duration = formatEventDuration(event.startAtUtc, event.endAtUtc);
  const isArchived = Boolean(event.archivedAtUtc);

  return (
    <div className={styles.viewCard}>
      <div className={styles.row} style={{ alignItems: "center", justifyContent: "space-between" }}>
        <strong style={{ fontSize: "1.125rem", color: "#f8fafc" }}>{event.title}</strong>
        {duration && <span className={`${styles.badge} ${styles.badgeNeutral}`}>{duration}</span>}
      </div>

      <div className={styles.detailGrid}>
        <div>
          <span className={styles.detailLabel}>Start time</span>
          <span className={styles.detailValue}>{new Date(event.startAtUtc).toLocaleString()}</span>
        </div>
        <div>
          <span className={styles.detailLabel}>End time</span>
          <span className={styles.detailValue}>{new Date(event.endAtUtc).toLocaleString()}</span>
        </div>
        <div>
          <span className={styles.detailLabel}>Location</span>
          <span className={styles.detailValue}>{event.location || "Not specified"}</span>
        </div>
      </div>

      {event.description && (
        <div>
          <span className={styles.detailLabel}>Agenda / Notes</span>
          <p className={styles.muted} style={{ margin: 0 }}>
            {event.description}
          </p>
        </div>
      )}

      <div className={styles.row} style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={() => onEdit(event)}
          className={`${styles.primaryButton} ${styles.inlineIconButton}`}
        >
          <EditIcon />
          <span>Edit Event</span>
        </button>
        <button
          type="button"
          onClick={() => onArchiveToggle(event.id, !isArchived)}
          className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
        >
          {isArchived ? <RestoreIcon /> : <ArchiveIcon />}
          <span>{isArchived ? "Restore Event" : "Archive Event"}</span>
        </button>
        {userRole === "Admin" && (
          <button type="button" onClick={() => onDelete(event.id)} className={styles.dangerButton}>
            Delete Event
          </button>
        )}
      </div>
    </div>
  );
}
