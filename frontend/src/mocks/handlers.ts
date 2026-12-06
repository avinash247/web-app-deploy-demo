import { http, HttpResponse } from "msw";
import {
  ArchiveTaskRequestSchema,
  ArchiveTaskResponseSchema,
  CreateTaskRequestSchema,
  CreateTaskResponseSchema,
  DeleteTaskRequestSchema,
  DeleteTaskResponseSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  TaskItemSchema,
  TaskPriority,
  ToggleTaskRequestSchema,
  ToggleTaskResponseSchema,
  type TaskItem,
} from "@/gen/tasks/v1/tasks_pb";
import {
  ArchiveEventRequestSchema,
  ArchiveEventResponseSchema,
  CreateEventRequestSchema,
  CreateEventResponseSchema,
  DeleteEventRequestSchema,
  DeleteEventResponseSchema,
  EventItemSchema,
  ListEventsRequestSchema,
  ListEventsResponseSchema,
  UpdateEventRequestSchema,
  UpdateEventResponseSchema,
  type EventItem,
} from "@/gen/schedule/v1/events_pb";
import { create } from "@bufbuild/protobuf";
import type { AuthUser } from "@/lib/authClient";
import {
  decodeGrpcWebRequest,
  encodeGrpcWebError,
  encodeGrpcWebResponse,
} from "./grpcWebCodec";

interface StoredTask {
  item: TaskItem;
  ownerId: string;
}

let store: StoredTask[] = [];
let eventStore: EventItem[] = [];
let currentSession: AuthUser | null = null;

export function resetMockSession(user: AuthUser | null = null) {
  currentSession = user;
}

export function resetMockTasks(
  initial: Array<{
    id: string;
    title: string;
    completed: boolean;
    ownerId?: string;
    priority?: TaskPriority;
    dueAtUtc?: string;
    archivedAtUtc?: string;
  }> = []
) {
  store = initial.map((entry) => ({
    ownerId: entry.ownerId ?? "alice",
    item: create(TaskItemSchema, {
      id: entry.id,
      title: entry.title,
      completed: entry.completed,
      priority: entry.priority ?? TaskPriority.MEDIUM,
      dueAtUtc: entry.dueAtUtc ?? "",
      createdAtUtc: "2026-12-05T10:00:00.0000000Z",
      archivedAtUtc: entry.archivedAtUtc ?? "",
    }),
  }));
}

export function resetMockEvents(
  initial: Array<{
    id: string;
    title: string;
    description?: string;
    startAtUtc: string;
    endAtUtc: string;
    location?: string;
    ownerId?: string;
    archivedAtUtc?: string;
  }> = []
) {
  eventStore = initial.map((entry) =>
    create(EventItemSchema, {
      id: entry.id,
      title: entry.title,
      description: entry.description ?? "",
      startAtUtc: entry.startAtUtc,
      endAtUtc: entry.endAtUtc,
      location: entry.location ?? "",
      ownerId: entry.ownerId ?? "alice",
      createdAtUtc: "2026-12-05T10:00:00.0000000Z",
      archivedAtUtc: entry.archivedAtUtc ?? "",
    })
  );
}

const grpcHeaders = {
  "content-type": "application/grpc-web+proto",
};

const demoUsers: Record<string, { password: string; role: "Member" | "Admin" }> = {
  alice: { password: "AlicePass123!", role: "Member" },
  admin: { password: "AdminPass123!", role: "Admin" },
};

export const handlers = [
  http.get("*/auth/session", () => {
    return HttpResponse.json({
      authenticated: currentSession !== null,
      user: currentSession,
    });
  }),

  http.get("*/auth/me", () => {
    if (!currentSession) {
      return new HttpResponse(null, { status: 401 });
    }
    return HttpResponse.json(currentSession);
  }),

  http.post("*/auth/login", async ({ request }) => {
    const body = (await request.json()) as { username?: string; password?: string };
    const username = (body.username ?? "").trim().toLowerCase();
    const record = demoUsers[username];
    if (!record || record.password !== body.password) {
      return new HttpResponse(null, { status: 401 });
    }
    currentSession = { username, role: record.role };
    return HttpResponse.json(currentSession);
  }),

  http.post("*/auth/logout", () => {
    currentSession = null;
    return HttpResponse.json({ signedOut: true });
  }),

  http.post("*/tasks.v1.TaskService/ListTasks", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(ListTasksRequestSchema, await request.arrayBuffer());
    const q = req.search.trim().toLowerCase();
    const fromMs = req.fromUtc ? new Date(req.fromUtc).getTime() : null;
    const toMs = req.toUtc ? new Date(req.toUtc).getTime() : null;
    const visible = store
      .filter((t) => currentSession!.role === "Admin" || t.ownerId === currentSession!.username)
      .filter((t) => {
        const isArchived = Boolean(t.item.archivedAtUtc);
        if (req.archivedOnly) {
          if (!isArchived) {
            return false;
          }
          const archMs = new Date(t.item.archivedAtUtc).getTime();
          if (fromMs !== null && archMs < fromMs) {
            return false;
          }
          if (toMs !== null && archMs > toMs) {
            return false;
          }
          return true;
        }
        return req.includeArchived || !isArchived;
      })
      .filter((t) => req.includeCompleted || !t.item.completed)
      .filter((t) => !req.priorityFilter || t.item.priority === req.priorityFilter)
      .filter((t) => !q || t.item.title.toLowerCase().includes(q))
      .map((t) => t.item);

    return new HttpResponse(encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: visible }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/CreateTask", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(CreateTaskRequestSchema, await request.arrayBuffer());
    const title = req.title.trim();
    if (!title) {
      return new HttpResponse(encodeGrpcWebError(3, "Task title cannot be empty."), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    if (title.length > 120) {
      return new HttpResponse(encodeGrpcWebError(3, "Task title cannot exceed 120 characters."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const created = create(TaskItemSchema, {
      id: `mock-${store.length + 1}`,
      title,
      completed: false,
      priority: req.priority || TaskPriority.MEDIUM,
      dueAtUtc: req.dueAtUtc,
      createdAtUtc: new Date().toISOString(),
    });
    store = [{ item: created, ownerId: currentSession.username }, ...store];
    return new HttpResponse(encodeGrpcWebResponse(CreateTaskResponseSchema, { task: created }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/ToggleTask", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(ToggleTaskRequestSchema, await request.arrayBuffer());
    const target = store.find((t) => t.item.id === req.id);
    if (!target) {
      return new HttpResponse(encodeGrpcWebError(5, `Task '${req.id}' was not found.`), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    if (currentSession.role !== "Admin" && target.ownerId !== currentSession.username) {
      return new HttpResponse(
        encodeGrpcWebError(7, "You do not have permission to modify this task."),
        { status: 200, headers: grpcHeaders }
      );
    }

    const updated = create(TaskItemSchema, {
      ...target.item,
      completed: !target.item.completed,
    });
    store = store.map((t) => (t.item.id === req.id ? { ...t, item: updated } : t));
    return new HttpResponse(encodeGrpcWebResponse(ToggleTaskResponseSchema, { task: updated }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/DeleteTask", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    if (currentSession.role !== "Admin") {
      return new HttpResponse(encodeGrpcWebError(7, "Permission denied."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(DeleteTaskRequestSchema, await request.arrayBuffer());
    const existed = store.some((t) => t.item.id === req.id);
    store = store.filter((t) => t.item.id !== req.id);
    return new HttpResponse(encodeGrpcWebResponse(DeleteTaskResponseSchema, { deleted: existed }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/ArchiveTask", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(ArchiveTaskRequestSchema, await request.arrayBuffer());
    const target = store.find((t) => t.item.id === req.id);
    if (!target) {
      return new HttpResponse(encodeGrpcWebError(5, `Task '${req.id}' was not found.`), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    if (currentSession.role !== "Admin" && target.ownerId !== currentSession.username) {
      return new HttpResponse(
        encodeGrpcWebError(7, "You do not have permission to modify this task."),
        { status: 200, headers: grpcHeaders }
      );
    }

    const updated = create(TaskItemSchema, {
      ...target.item,
      archivedAtUtc: req.archived ? new Date().toISOString() : "",
    });
    store = store.map((t) => (t.item.id === req.id ? { ...t, item: updated } : t));
    return new HttpResponse(encodeGrpcWebResponse(ArchiveTaskResponseSchema, { task: updated }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/schedule.v1.EventService/ListEvents", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(ListEventsRequestSchema, await request.arrayBuffer());
    const fromMs = req.fromUtc ? new Date(req.fromUtc).getTime() : null;
    const toMs = req.toUtc ? new Date(req.toUtc).getTime() : null;
    const visible = eventStore
      .filter((e) => currentSession!.role === "Admin" || e.ownerId === currentSession!.username)
      .filter((e) => {
        const isArchived = Boolean(e.archivedAtUtc);
        if (req.archivedOnly) {
          if (!isArchived) {
            return false;
          }
          const archMs = new Date(e.archivedAtUtc).getTime();
          if (fromMs !== null && archMs < fromMs) {
            return false;
          }
          if (toMs !== null && archMs > toMs) {
            return false;
          }
          return true;
        }
        return req.includeArchived || !isArchived;
      });

    return new HttpResponse(encodeGrpcWebResponse(ListEventsResponseSchema, { events: visible }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/schedule.v1.EventService/CreateEvent", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(CreateEventRequestSchema, await request.arrayBuffer());
    if (!req.title.trim()) {
      return new HttpResponse(encodeGrpcWebError(3, "Event title cannot be empty."), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    if (new Date(req.endAtUtc) <= new Date(req.startAtUtc)) {
      return new HttpResponse(encodeGrpcWebError(3, "Event end time must be after start time."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const created = create(EventItemSchema, {
      id: `evt-${eventStore.length + 1}`,
      title: req.title.trim(),
      description: req.description.trim(),
      location: req.location.trim(),
      startAtUtc: req.startAtUtc,
      endAtUtc: req.endAtUtc,
      ownerId: currentSession.username,
      createdAtUtc: new Date().toISOString(),
    });
    eventStore = [...eventStore, created];
    return new HttpResponse(encodeGrpcWebResponse(CreateEventResponseSchema, { event: created }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/schedule.v1.EventService/UpdateEvent", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(UpdateEventRequestSchema, await request.arrayBuffer());
    const existing = eventStore.find((e) => e.id === req.id);
    if (!existing) {
      return new HttpResponse(encodeGrpcWebError(5, `Event '${req.id}' was not found.`), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    const updated = create(EventItemSchema, {
      ...existing,
      title: req.title.trim(),
      description: req.description.trim(),
      location: req.location.trim(),
      startAtUtc: req.startAtUtc,
      endAtUtc: req.endAtUtc,
    });
    eventStore = eventStore.map((e) => (e.id === req.id ? updated : e));
    return new HttpResponse(encodeGrpcWebResponse(UpdateEventResponseSchema, { event: updated }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/schedule.v1.EventService/DeleteEvent", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }
    if (currentSession.role !== "Admin") {
      return new HttpResponse(encodeGrpcWebError(7, "Permission denied."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(DeleteEventRequestSchema, await request.arrayBuffer());
    const existed = eventStore.some((e) => e.id === req.id);
    eventStore = eventStore.filter((e) => e.id !== req.id);
    return new HttpResponse(encodeGrpcWebResponse(DeleteEventResponseSchema, { deleted: existed }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/schedule.v1.EventService/ArchiveEvent", async ({ request }) => {
    if (!currentSession) {
      return new HttpResponse(encodeGrpcWebError(16, "Authentication required."), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const req = decodeGrpcWebRequest(ArchiveEventRequestSchema, await request.arrayBuffer());
    const existing = eventStore.find((e) => e.id === req.id);
    if (!existing) {
      return new HttpResponse(encodeGrpcWebError(5, `Event '${req.id}' was not found.`), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const updated = create(EventItemSchema, {
      ...existing,
      archivedAtUtc: req.archived ? new Date().toISOString() : "",
    });
    eventStore = eventStore.map((e) => (e.id === req.id ? updated : e));
    return new HttpResponse(encodeGrpcWebResponse(ArchiveEventResponseSchema, { event: updated }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),
];
