"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { EventItem } from "@/gen/schedule/v1/events_pb";
import type { AuthUser } from "@/lib/authClient";
import { createEventClient, type EventServiceClient } from "@/lib/grpcClient";

interface SchedulePanelProps {
  user: AuthUser;
  client?: EventServiceClient;
}

function toIsoUtc(localValue: string): string {
  if (!localValue) {
    return "";
  }
  const parsed = new Date(localValue);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

export function SchedulePanel({ user, client }: SchedulePanelProps) {
  const eventClient = useMemo(() => client ?? createEventClient(), [client]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startLocal, setStartLocal] = useState("2026-12-10T09:00");
  const [endLocal, setEndLocal] = useState("2026-12-10T10:00");

  const refreshEvents = useCallback(async () => {
    try {
      const response = await eventClient.listEvents({});
      setEvents(response.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load events");
    } finally {
      setLoading(false);
    }
  }, [eventClient]);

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
          setError(err instanceof Error ? err.message : "Failed to load events");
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
  }, [eventClient]);

  const handleCreate = async (e: FormEvent) => {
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
      await eventClient.createEvent({
        title: trimmed,
        description: description.trim(),
        location: location.trim(),
        startAtUtc,
        endAtUtc,
      });
      setTitle("");
      setDescription("");
      setLocation("");
      await refreshEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule event");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await eventClient.deleteEvent({ id });
      await refreshEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete event");
    }
  };

  return (
    <div aria-label="Schedule and events">
      <form onSubmit={handleCreate} style={{ display: "grid", gap: "0.75rem", marginBottom: "1rem" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          <input
            type="text"
            aria-label="Event title"
            placeholder="Event title (e.g., Release Review)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={submitting}
            style={{
              padding: "0.625rem 0.875rem",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#f8fafc",
            }}
          />
          <input
            type="text"
            aria-label="Event location"
            placeholder="Location (e.g., Room 4A / Teams)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            disabled={submitting}
            style={{
              padding: "0.625rem 0.875rem",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#f8fafc",
            }}
          />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.8125rem", color: "#cbd5e1" }}>
            Start time
            <input
              type="datetime-local"
              aria-label="Start time"
              value={startLocal}
              onChange={(e) => setStartLocal(e.target.value)}
              disabled={submitting}
              style={{
                padding: "0.5rem 0.75rem",
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#f8fafc",
              }}
            />
          </label>
          <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.8125rem", color: "#cbd5e1" }}>
            End time
            <input
              type="datetime-local"
              aria-label="End time"
              value={endLocal}
              onChange={(e) => setEndLocal(e.target.value)}
              disabled={submitting}
              style={{
                padding: "0.5rem 0.75rem",
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#f8fafc",
              }}
            />
          </label>
        </div>

        <div style={{ display: "flex", gap: "0.75rem" }}>
          <input
            type="text"
            aria-label="Event description"
            placeholder="Agenda / notes (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={submitting}
            style={{
              flex: 1,
              padding: "0.625rem 0.875rem",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#f8fafc",
            }}
          />
          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: "0.625rem 1.25rem",
              borderRadius: 8,
              border: "none",
              background: "#0369a1",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {submitting ? "Scheduling..." : "Schedule Event"}
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          style={{
            background: "#450a0a",
            color: "#fecaca",
            padding: "0.75rem 1rem",
            borderRadius: 8,
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.75rem" }}>
        <span style={{ color: "#cbd5e1", fontSize: "0.875rem" }}>
          {events.length} {events.length === 1 ? "scheduled event" : "scheduled events"}
        </span>
      </div>

      {loading ? (
        <p style={{ color: "#cbd5e1" }}>Loading events...</p>
      ) : events.length === 0 ? (
        <p style={{ color: "#cbd5e1" }}>No events scheduled yet. Add one above!</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
          {events.map((evt) => (
            <li
              key={evt.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "1rem",
                padding: "0.875rem 1rem",
                background: "#0f172a",
                borderRadius: 8,
                border: "1px solid #334155",
              }}
            >
              <div style={{ display: "grid", gap: "0.25rem" }}>
                <strong style={{ color: "#f8fafc" }}>{evt.title}</strong>
                <span style={{ color: "#cbd5e1", fontSize: "0.8125rem" }}>
                  {new Date(evt.startAtUtc).toLocaleString()} – {new Date(evt.endAtUtc).toLocaleString()}
                  {evt.location ? ` · ${evt.location}` : ""}
                </span>
                {evt.description && (
                  <span style={{ color: "#cbd5e1", fontSize: "0.8125rem" }}>{evt.description}</span>
                )}
              </div>
              {user.role === "Admin" && (
                <button
                  type="button"
                  onClick={() => void handleDelete(evt.id)}
                  aria-label={`Delete event ${evt.title}`}
                  style={{
                    background: "transparent",
                    color: "#fca5a5",
                    border: "1px solid #991b1b",
                    borderRadius: 6,
                    padding: "0.25rem 0.625rem",
                    cursor: "pointer",
                  }}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
