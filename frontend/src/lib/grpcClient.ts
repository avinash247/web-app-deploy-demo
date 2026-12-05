import { createClient, type Client } from "@connectrpc/connect";
import { createGrpcWebTransport } from "@connectrpc/connect-web";
import { TaskService } from "@/gen/tasks/v1/tasks_pb";

export type TaskServiceClient = Client<typeof TaskService>;

export function getGrpcBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_GRPC_URL) {
    return process.env.NEXT_PUBLIC_GRPC_URL;
  }
  if (typeof window !== "undefined" && window.location.origin && window.location.origin !== "null") {
    return window.location.origin;
  }
  return "http://127.0.0.1:3000";
}

export function createTaskClient(baseUrl = getGrpcBaseUrl()): TaskServiceClient {
  const transport = createGrpcWebTransport({
    baseUrl,
    fetch: (input, init) => fetch(input, { ...init, credentials: "include" }),
  });
  return createClient(TaskService, transport);
}
