import { http, HttpResponse } from "msw";
import {
  CreateTaskRequestSchema,
  CreateTaskResponseSchema,
  DeleteTaskRequestSchema,
  DeleteTaskResponseSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  ToggleTaskRequestSchema,
  ToggleTaskResponseSchema,
  type TaskItem,
} from "@/gen/tasks/v1/tasks_pb";
import { create } from "@bufbuild/protobuf";
import { TaskItemSchema } from "@/gen/tasks/v1/tasks_pb";
import {
  decodeGrpcWebRequest,
  encodeGrpcWebError,
  encodeGrpcWebResponse,
} from "./grpcWebCodec";

let store: TaskItem[] = [];

export function resetMockTasks(initial: Array<{ id: string; title: string; completed: boolean }> = []) {
  store = initial.map((item) =>
    create(TaskItemSchema, {
      id: item.id,
      title: item.title,
      completed: item.completed,
      createdAtUtc: "2026-12-05T10:00:00.0000000Z",
    })
  );
}

const grpcHeaders = {
  "content-type": "application/grpc-web+proto",
};

export const handlers = [
  http.post("*/tasks.v1.TaskService/ListTasks", async ({ request }) => {
    const req = decodeGrpcWebRequest(ListTasksRequestSchema, await request.arrayBuffer());
    const tasks = req.includeCompleted ? store : store.filter((t) => !t.completed);
    return new HttpResponse(encodeGrpcWebResponse(ListTasksResponseSchema, { tasks }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/CreateTask", async ({ request }) => {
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
    store = [created, ...store];
    return new HttpResponse(encodeGrpcWebResponse(CreateTaskResponseSchema, { task: created }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/ToggleTask", async ({ request }) => {
    const req = decodeGrpcWebRequest(ToggleTaskRequestSchema, await request.arrayBuffer());
    const target = store.find((t) => t.id === req.id);
    if (!target) {
      return new HttpResponse(encodeGrpcWebError(5, `Task '${req.id}' was not found.`), {
        status: 200,
        headers: grpcHeaders,
      });
    }

    const updated = create(TaskItemSchema, {
      ...target,
      completed: !target.completed,
    });
    store = store.map((t) => (t.id === req.id ? updated : t));
    return new HttpResponse(encodeGrpcWebResponse(ToggleTaskResponseSchema, { task: updated }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),

  http.post("*/tasks.v1.TaskService/DeleteTask", async ({ request }) => {
    const req = decodeGrpcWebRequest(DeleteTaskRequestSchema, await request.arrayBuffer());
    const existed = store.some((t) => t.id === req.id);
    store = store.filter((t) => t.id !== req.id);
    return new HttpResponse(encodeGrpcWebResponse(DeleteTaskResponseSchema, { deleted: existed }), {
      status: 200,
      headers: grpcHeaders,
    });
  }),
];
