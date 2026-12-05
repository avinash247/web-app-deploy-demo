import { http, HttpResponse } from "msw";
import {
  CreateTaskRequestSchema,
  CreateTaskResponseSchema,
  DeleteTaskRequestSchema,
  DeleteTaskResponseSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  TaskItemSchema,
  ToggleTaskRequestSchema,
  ToggleTaskResponseSchema,
  type TaskItem,
} from "@/gen/tasks/v1/tasks_pb";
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
let currentSession: AuthUser | null = null;

export function resetMockSession(user: AuthUser | null = null) {
  currentSession = user;
}

export function resetMockTasks(
  initial: Array<{ id: string; title: string; completed: boolean; ownerId?: string }> = []
) {
  store = initial.map((entry) => ({
    ownerId: entry.ownerId ?? "alice",
    item: create(TaskItemSchema, {
      id: entry.id,
      title: entry.title,
      completed: entry.completed,
      createdAtUtc: "2026-12-05T10:00:00.0000000Z",
    }),
  }));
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
    const visible = store
      .filter((t) => currentSession!.role === "Admin" || t.ownerId === currentSession!.username)
      .filter((t) => req.includeCompleted || !t.item.completed)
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
];
