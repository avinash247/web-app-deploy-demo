import { expect, test } from "@playwright/test";
import { create } from "@bufbuild/protobuf";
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
} from "../src/gen/tasks/v1/tasks_pb";
import {
  decodeGrpcWebRequest,
  encodeGrpcWebResponse,
} from "../src/mocks/grpcWebCodec";

test("Next.js SSR renders TaskBoard and handles full CRUD flow", async ({ page }) => {
  // Unless E2E_REAL_BACKEND=1 is set, stub the gRPC-Web network boundary in Playwright
  // so frontend E2E tests remain self-contained in CI.
  if (process.env.E2E_REAL_BACKEND !== "1") {
    let tasks: TaskItem[] = [];

    await page.route("**/tasks.v1.TaskService/*", async (route) => {
      const url = route.request().url();
      const postBuf = route.request().postDataBuffer();
      const ab = postBuf
        ? postBuf.buffer.slice(postBuf.byteOffset, postBuf.byteOffset + postBuf.byteLength)
        : new ArrayBuffer(0);

      let responseBuf: ArrayBuffer;
      if (url.endsWith("/ListTasks")) {
        const req = decodeGrpcWebRequest(ListTasksRequestSchema, ab);
        const filtered = req.includeCompleted ? tasks : tasks.filter((t) => !t.completed);
        responseBuf = encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: filtered });
      } else if (url.endsWith("/CreateTask")) {
        const req = decodeGrpcWebRequest(CreateTaskRequestSchema, ab);
        const created = create(TaskItemSchema, {
          id: `e2e-${tasks.length + 1}`,
          title: req.title.trim(),
          completed: false,
          createdAtUtc: new Date().toISOString(),
        });
        tasks = [created, ...tasks];
        responseBuf = encodeGrpcWebResponse(CreateTaskResponseSchema, { task: created });
      } else if (url.endsWith("/ToggleTask")) {
        const req = decodeGrpcWebRequest(ToggleTaskRequestSchema, ab);
        const found = tasks.find((t) => t.id === req.id)!;
        const updated = create(TaskItemSchema, { ...found, completed: !found.completed });
        tasks = tasks.map((t) => (t.id === req.id ? updated : t));
        responseBuf = encodeGrpcWebResponse(ToggleTaskResponseSchema, { task: updated });
      } else if (url.endsWith("/DeleteTask")) {
        const req = decodeGrpcWebRequest(DeleteTaskRequestSchema, ab);
        tasks = tasks.filter((t) => t.id !== req.id);
        responseBuf = encodeGrpcWebResponse(DeleteTaskResponseSchema, { deleted: true });
      } else {
        await route.fallback();
        return;
      }

      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "application/grpc-web+proto",
          "access-control-allow-origin": "*",
        },
        body: Buffer.from(responseBuf),
      });
    });
  }

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Enterprise Task Board" })).toBeVisible();

  const title = `E2E Validation Task ${Date.now()}`;
  await page.getByLabel("New task title").fill(title);
  await page.getByRole("button", { name: "Add Task" }).click();

  await expect(page.getByText(title)).toBeVisible();

  const toggle = page.getByLabel(`Toggle ${title}`);
  await toggle.click();
  await expect(toggle).toBeChecked();

  await page.getByLabel(`Delete ${title}`).click();
  await expect(page.getByText(title)).not.toBeVisible();
});
