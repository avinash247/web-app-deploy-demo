"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import type { AuthUser } from "@/lib/authClient";
import { getErrorMessage, isUnauthenticatedError } from "@/lib/errorUtils";
import { createEventClient, type EventServiceClient } from "@/lib/grpcClient";
import styles from "./Workspace.module.css";

interface SchedulePanelProps {
  user: AuthUser;
  client?: EventServiceClient;
  onSessionExpired?: () => void;
}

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

function getDefaultWindow(): { start: string; end: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return { start: toLocalInputValue(start), end: toLocalInputValue(end) };
}

export function SchedulePanel({ user, client, onSessionExpired }: SchedulePanelProps) {
  const eventClient = useMemo(() => client ?? createEventClient(), [client]);
  const defaults = useMemo(() => getDefaultWindow(), []);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startLocal, setStartLocal] = useState(defaults.start);
  const [endLocal, setEndLocal] = useState(defaults.end);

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

  const resetForm = useCallback(() => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setLocation("");
    const nextDefaults = getDefaultWindow();
    setStartLocal(nextDefaults.start);
    setEndLocal(nextDefaults.end);
  }, []);

  const refreshEvents = useCallback(async () => {
    try {
      const response = await eventClient.listEvents({});
      setEvents(response.events);
    } catch (err) {
      handleFailure(err, "Failed to load events");
    } finally {
      setLoading(false);
    }
  }, [eventClient, handleFailure]);

  useEffect(() => {
    let cancelled = false;

    eventClient
      .listEvents({})
      .then((response) => {
        if (!cancelled) {
          setEvents(response.events);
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
  }, [eventClient, handleFailure]);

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
      } else {
        await eventClient.createEvent({
          title: trimmed,
          description: description.trim(),
          location: location.trim(),
          startAtUtc,
          endAtUtc,
        });
      }
      resetForm();
      await refreshEvents();
    } catch (err) {
      handleFailure(err, editingId ? "Failed to update event" : "Failed to schedule event");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (evt: EventItem) => {
    setError(null);
    setEditingId(evt.id);
    setTitle(evt.title);
    setDescription(evt.description);
    setLocation(evt.location);
    setStartLocal(toLocalInputValue(new Date(evt.startAtUtc)));
    setEndLocal(toLocalInputValue(new Date(evt.endAtUtc)));
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await eventClient.deleteEvent({ id });
      if (editingId === id) {
        resetForm();
      }
      await refreshEvents();
    } catch (err) {
      handleFailure(err, "Failed to delete event");
    }
  };

  return (
    <div aria-label="Schedule and events">
      <form onSubmit={handleSubmit} className={styles.formGrid}>
        <div className={styles.twoCol}>
          <input
            type="text"
            aria-label="Event title"
            placeholder="Event title (e.g., Release Review)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
          <input
            type="text"
            aria-label="Event location"
            placeholder="Location (e.g., Room 4A / Teams)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            disabled={submitting}
            className={styles.input}
          />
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

        <div className={styles.row}>
          <input
            type="text"
            aria-label="Event description"
            placeholder="Agenda / notes (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={submitting}
            className={`${styles.input} ${styles.flex1}`}
          />
          {editingId && (
            <button type="button" onClick={resetForm} className={styles.secondaryButton}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={submitting} className={styles.primaryButton}>
            {submitting
              ? editingId
                ? "Saving..."
                : "Scheduling..."
              : editingId
                ? "Save Event"
                : "Schedule Event"}
          </button>
        </div>
      </form>

      {error && (
        <div role="alert" className={styles.alert}>
          {error}
        </div>
      )}

      <div className={styles.toolbar}>
        <span className={styles.muted}>
          {events.length} {events.length === 1 ? "scheduled event" : "scheduled events"}
        </span>
      </div>

      {loading ? (
        <p className={styles.muted}>Loading events...</p>
      ) : events.length === 0 ? (
        <p className={styles.muted}>No events scheduled yet. Add one above!</p>
      ) : (
        <ul className={styles.list}>
          {events.map((evt) => (
            <li key={evt.id} className={styles.listItem}>
              <div style={{ display: "grid", gap: "0.25rem" }}>
                <strong className={styles.titleActive}>{evt.title}</strong>
                <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                  {new Date(evt.startAtUtc).toLocaleString()} – {new Date(evt.endAtUtc).toLocaleString()}
                  {evt.location ? ` · ${evt.location}` : ""}
                </span>
                {evt.description && (
                  <span className={styles.muted} style={{ fontSize: "0.8125rem" }}>
                    {evt.description}
                  </span>
                )}
              </div>
              <div className={styles.row} style={{ gap: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => handleEdit(evt)}
                  aria-label={`Edit event ${evt.title}`}
                  className={styles.secondaryButton}
                >
                  Edit
                </button>
                {user.role === "Admin" && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(evt.id)}
                    aria-label={`Delete event ${evt.title}`}
                    className={styles.dangerButton}
                  >
                    Delete
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
