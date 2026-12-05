import { createClient, type Client } from "@connectrpc/connect";
import { createGrpcWebTransport } from "@connectrpc/connect-web";
import { TaskService } from "@/gen/tasks/v1/tasks_pb";

export type TaskServiceClient = Client<typeof TaskService>;

export function getGrpcBaseUrl(): string {
  return process.env.NEXT_PUBLIC_GRPC_URL || "http://127.0.0.1:5055";
}

export function createTaskClient(baseUrl = getGrpcBaseUrl()): TaskServiceClient {
  const transport = createGrpcWebTransport({ baseUrl });
  return createClient(TaskService, transport);
}
