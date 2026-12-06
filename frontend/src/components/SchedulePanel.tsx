"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import type { AuthUser } from "@/lib/authClient";
import { getErrorMessage, isUnauthenticatedError } from "@/lib/errorUtils";
import { createEventClient, type EventServiceClient } from "@/lib/grpcClient";
import { EditIcon, EventIcon, EyeIcon, PinIcon, PlusIcon, TrashIcon } from "./Icons";
import styles from "./Workspace.module.css";

export interface SchedulePanelHandle {
  openView: (evt: EventItem) => void;
  openEdit: (evt: EventItem) => void;
}

interface SchedulePanelProps {
  ref?: Ref<SchedulePanelHandle>;
  user: AuthUser;
  client?: EventServiceClient;
  searchQuery?: string;
  refreshNonce?: number;
  suppressRender?: boolean;
  onSessionExpired?: () => void;
  onEventsChange?: (events: EventItem[]) => void;
  onSwitchToTasks?: () => void;
}

type EventViewMode = "list" | "create" | "edit" | "view";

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

function toLocalDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getDefaultWindow(): { start: string; end: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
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

function formatDuration(startIso: string, endIso: string): string {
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

export function SchedulePanel({
  ref,
  user,
  client,
  searchQuery = "",
  refreshNonce = 0,
  suppressRender = false,
  onSessionExpired,
  onEventsChange,
  onSwitchToTasks,
}: SchedulePanelProps) {
  const eventClient = useMemo(() => client ?? createEventClient(), [client]);
  const defaults = useMemo(() => getDefaultWindow(), []);
  const weekDays = useMemo(() => buildWeekStrip(), []);

  const [mode, setMode] = useState<EventViewMode>("list");
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startLocal, setStartLocal] = useState(defaults.start);
  const [endLocal, setEndLocal] = useState(defaults.end);

  const populateFormFromEvent = useCallback((evt: EventItem) => {
    setEditingId(evt.id);
    setSelectedEvent(evt);
    setTitle(evt.title);
    setDescription(evt.description);
    setLocation(evt.location);
    setStartLocal(toLocalInputValue(new Date(evt.startAtUtc)));
    setEndLocal(toLocalInputValue(new Date(evt.endAtUtc)));
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      openView: (evt: EventItem) => {
        setError(null);
        setFeedback(null);
        setSelectedEvent(evt);
        setMode("view");
      },
      openEdit: (evt: EventItem) => {
        setError(null);
        setFeedback(null);
        populateFormFromEvent(evt);
        setMode("edit");
      },
    }),
    [populateFormFromEvent]
  );

  const handleFailure = useCallback(
    (err: unknown, fallback: string) => {
      if (isUnauthenticatedError(err)) {
        onSessionExpired?.();
        return;
      }
      setError(getErrorMessage(err, fallback));
    },
    [onSessionExpired]
  );

  const resetFormFields = useCallback(() => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setLocation("");
    const nextDefaults = getDefaultWindow();
    setStartLocal(selectedDay ? `${selectedDay}T09:00` : nextDefaults.start);
    setEndLocal(selectedDay ? `${selectedDay}T10:00` : nextDefaults.end);
  }, [selectedDay]);

  const syncEvents = useCallback(
    (loaded: EventItem[]) => {
      setEvents(loaded);
      onEventsChange?.(loaded);
      setSelectedEvent((prev) => (prev ? loaded.find((e) => e.id === prev.id) ?? prev : null));
    },
    [onEventsChange]
  );

  const refreshEvents = useCallback(async () => {
    try {
      const response = await eventClient.listEvents({});
      syncEvents(response.events);
    } catch (err) {
      handleFailure(err, "Failed to load events");
    } finally {
      setLoading(false);
    }
  }, [eventClient, handleFailure, syncEvents]);

  useEffect(() => {
    let cancelled = false;

    eventClient
      .listEvents({})
      .then((response) => {
        if (!cancelled) {
          syncEvents(response.events);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          handleFailure(err, "Failed to load events");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [eventClient, handleFailure, refreshNonce, syncEvents]);

  const openCreateMode = () => {
    setError(null);
    setFeedback(null);
    resetFormFields();
    setMode("create");
  };

  const openViewMode = (evt: EventItem) => {
    setError(null);
    setSelectedEvent(evt);
    setMode("view");
  };

  const openEditMode = (evt: EventItem) => {
    setError(null);
    setFeedback(null);
    populateFormFromEvent(evt);
    setMode("edit");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Please enter an event title.");
      return;
    }

    const startAtUtc = toIsoUtc(startLocal);
    const endAtUtc = toIsoUtc(endLocal);
    if (!startAtUtc || !endAtUtc) {
      setError("Please select valid start and end times.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      if (editingId) {
        await eventClient.updateEvent({
          id: editingId,
          title: trimmed,
          description: description.trim(),
          location: location.trim(),
          startAtUtc,
          endAtUtc,
        });
        setFeedback("Event updated.");
      } else {
        await eventClient.createEvent({
          title: trimmed,
          description: description.trim(),
          location: location.trim(),
          startAtUtc,
          endAtUtc,
        });
        setFeedback("Event scheduled.");
      }
      resetFormFields();
      setMode("list");
      await refreshEvents();
    } catch (err) {
      handleFailure(err, editingId ? "Failed to update event" : "Failed to schedule event");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setFeedback(null);
    try {
      await eventClient.deleteEvent({ id });
      if (editingId === id || selectedEvent?.id === id) {
        resetFormFields();
        setSelectedEvent(null);
        setMode("list");
      }
      setFeedback("Event deleted.");
      await refreshEvents();
    } catch (err) {
      handleFailure(err, "Failed to delete event");
    }
  };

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
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    setStartLocal(toLocalInputValue(start));
    setEndLocal(toLocalInputValue(end));
  };

  const visibleEvents = events
    .filter((evt) => eventMatchesSearch(evt, searchQuery))
    .filter((evt) => !selectedDay || toLocalDayKey(new Date(evt.startAtUtc)) === selectedDay);

  if (suppressRender) {
    return null;
  }

  if (mode === "create" || mode === "edit") {
    return (
      <div aria-label={mode === "edit" ? "Edit event" : "Create event"}>
        <div className={styles.sectionHeader}>
          <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
            <EventIcon className={styles.iconEvent} width={18} height={18} />
            <h3 className={styles.sectionTitle}>
              {mode === "edit" ? "Edit Event" : "Schedule New Event"}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              resetFormFields();
              setMode("list");
            }}
            className={styles.secondaryButton}
          >
            ← Back to schedule
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.alert}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className={`${styles.surfacePanel} ${styles.formGrid}`}>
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

          <div className={styles.row} style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => {
                resetFormFields();
                setMode("list");
              }}
              className={styles.secondaryButton}
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={styles.primaryButton}>
              {submitting
                ? mode === "edit"
                  ? "Saving..."
                  : "Scheduling..."
                : mode === "edit"
                  ? "Save Event"
                  : "Schedule Event"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (mode === "view" && selectedEvent) {
    const duration = formatDuration(selectedEvent.startAtUtc, selectedEvent.endAtUtc);
    return (
      <div aria-label="Event details">
        <div className={styles.sectionHeader}>
          <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
            <EventIcon className={styles.iconEvent} width={18} height={18} />
            <h3 className={styles.sectionTitle}>Event Details</h3>
          </div>
          <button type="button" onClick={() => setMode("list")} className={styles.secondaryButton}>
            ← Back to schedule
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.alert}>
            {error}
          </div>
        )}

        <div className={styles.viewCard}>
          <div className={styles.row} style={{ alignItems: "center", justifyContent: "space-between" }}>
            <strong style={{ fontSize: "1.125rem", color: "#f8fafc" }}>{selectedEvent.title}</strong>
            {duration && (
              <span className={`${styles.badge} ${styles.badgeNeutral}`}>{duration}</span>
            )}
          </div>

          <div className={styles.detailGrid}>
            <div>
              <span className={styles.detailLabel}>Start time</span>
              <span className={styles.detailValue}>
                {new Date(selectedEvent.startAtUtc).toLocaleString()}
              </span>
            </div>
            <div>
              <span className={styles.detailLabel}>End time</span>
              <span className={styles.detailValue}>
                {new Date(selectedEvent.endAtUtc).toLocaleString()}
              </span>
            </div>
            <div>
              <span className={styles.detailLabel}>Location</span>
              <span className={styles.detailValue}>{selectedEvent.location || "Not specified"}</span>
            </div>
          </div>

          {selectedEvent.description && (
            <div>
              <span className={styles.detailLabel}>Agenda / Notes</span>
              <p className={styles.muted} style={{ margin: 0 }}>
                {selectedEvent.description}
              </p>
            </div>
          )}

          <div className={styles.row} style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => openEditMode(selectedEvent)}
              className={`${styles.primaryButton} ${styles.inlineIconButton}`}
            >
              <EditIcon />
              <span>Edit Event</span>
            </button>
            {user.role === "Admin" && (
              <button
                type="button"
                onClick={() => void handleDelete(selectedEvent.id)}
                className={styles.dangerButton}
              >
                Delete Event
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div aria-label="Schedule and events">
      <div className={styles.sectionHeader}>
        <div className={styles.row} style={{ alignItems: "center", gap: "0.5rem" }}>
          <EventIcon className={styles.iconEvent} width={18} height={18} />
          <h3 className={styles.sectionTitle}>Weekly Schedule</h3>
        </div>
        <div className={styles.row} style={{ alignItems: "center" }}>
          {onSwitchToTasks && (
            <button type="button" onClick={onSwitchToTasks} className={styles.linkButton}>
              ← Back to tasks
            </button>
          )}
          <button
            type="button"
            onClick={openCreateMode}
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
          onClick={() => setSelectedDay(null)}
          className={`${styles.dayPill} ${selectedDay === null ? styles.dayPillActive : ""}`}
        >
          <span className={styles.dayName}>View</span>
          <span className={styles.dayNumber}>All</span>
        </button>
        {weekDays.map((day) => {
          const hasEvents = events.some((evt) => toLocalDayKey(new Date(evt.startAtUtc)) === day.key);
          const isActive = selectedDay === day.key;
          return (
            <button
              key={day.key}
              type="button"
              aria-pressed={isActive}
              aria-label={`Filter schedule ${day.weekday} ${day.dayNum}`}
              onClick={() => setSelectedDay(isActive ? null : day.key)}
              className={`${styles.dayPill} ${isActive ? styles.dayPillActive : ""}`}
            >
              <span className={styles.dayName}>{day.weekday}</span>
              <span className={styles.dayNumber}>{day.dayNum}</span>
              {hasEvents && <span className={styles.dayDot} aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div role="status" className={styles.toast}>
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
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
          {visibleEvents.length} {visibleEvents.length === 1 ? "scheduled event" : "scheduled events"}
        </span>
      </div>

      {loading ? (
        <p className={styles.muted}>Loading events...</p>
      ) : visibleEvents.length === 0 ? (
        selectedDay ? (
          <div className={styles.emptyState}>
            <p className={styles.muted} style={{ margin: 0 }}>
              No events scheduled for {selectedDay}.
            </p>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className={styles.secondaryButton}
            >
              Show all dates
            </button>
          </div>
        ) : (
          <p className={styles.muted}>No events scheduled yet. Use New Event above to schedule one!</p>
        )
      ) : (
        <ul className={styles.list}>
          {visibleEvents.map((evt) => {
            const startDate = new Date(evt.startAtUtc);
            const endDate = new Date(evt.endAtUtc);
            const timeLabel = startDate.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            const duration = formatDuration(evt.startAtUtc, evt.endAtUtc);

            return (
              <li key={evt.id} className={styles.timelineRow}>
                <div className={styles.timelineTime}>{timeLabel}</div>
                <div className={styles.timelineCard}>
                  <div style={{ display: "grid", gap: "0.3rem", flex: "1 1 220px", minWidth: 0 }}>
                    <div className={styles.itemMetaRow}>
                      <EventIcon className={styles.iconEvent} width={15} height={15} />
                      <strong className={styles.titleActive}>{evt.title}</strong>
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
                      onClick={() => openViewMode(evt)}
                      aria-label={`View event ${evt.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <EyeIcon />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditMode(evt)}
                      aria-label={`Edit event ${evt.title}`}
                      className={`${styles.secondaryButton} ${styles.inlineIconButton}`}
                    >
                      <EditIcon />
                      <span>Edit</span>
                    </button>
                    {user.role === "Admin" && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(evt.id)}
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
      )}
    </div>
  );
}
