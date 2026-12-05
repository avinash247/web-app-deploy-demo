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
  encodeGrpcWebError,
  encodeGrpcWebResponse,
} from "../src/mocks/grpcWebCodec";

test("Next.js Auth + Role Authorization + Full CRUD flow", async ({ page, context }) => {
  const isRealBackend = process.env.E2E_REAL_BACKEND === "1";

  if (!isRealBackend) {
    let session: { username: string; role: "Member" | "Admin" } | null = null;
    let tasks: Array<{ item: TaskItem; ownerId: string }> = [];

    await page.route("**/api/auth/*", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/session")) {
        await route.fulfill({
          status: 200,
          json: { authenticated: session !== null, user: session },
        });
        return;
      }

      if (url.endsWith("/me")) {
        if (!session) {
          await route.fulfill({ status: 401 });
          return;
        }
        await route.fulfill({ status: 200, json: session });
        return;
      }

      if (url.endsWith("/login")) {
        const body = route.request().postDataJSON() as { username: string; password: string };
        if (body.username === "alice" && body.password === "AlicePass123!") {
          session = { username: "alice", role: "Member" };
        } else if (body.username === "admin" && body.password === "AdminPass123!") {
          session = { username: "admin", role: "Admin" };
        } else {
          await route.fulfill({ status: 401 });
          return;
        }
        await route.fulfill({ status: 200, json: session });
        return;
      }

      if (url.endsWith("/logout")) {
        session = null;
        await route.fulfill({ status: 200, json: { signedOut: true } });
        return;
      }

      await route.fallback();
    });

    await page.route("**/tasks.v1.TaskService/*", async (route) => {
      if (!session) {
        await route.fulfill({
          status: 200,
          headers: { "content-type": "application/grpc-web+proto" },
          body: Buffer.from(encodeGrpcWebError(16, "Authentication required.")),
        });
        return;
      }

      const url = route.request().url();
      const postBuf = route.request().postDataBuffer() ?? new Uint8Array();

      let responseBuf: ArrayBuffer;
      if (url.endsWith("/ListTasks")) {
        const req = decodeGrpcWebRequest(ListTasksRequestSchema, postBuf);
        const visible = tasks
          .filter((t) => session!.role === "Admin" || t.ownerId === session!.username)
          .filter((t) => req.includeCompleted || !t.item.completed)
          .map((t) => t.item);
        responseBuf = encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: visible });
      } else if (url.endsWith("/CreateTask")) {
        const req = decodeGrpcWebRequest(CreateTaskRequestSchema, postBuf);
        const created = create(TaskItemSchema, {
          id: `e2e-${tasks.length + 1}`,
          title: req.title.trim(),
          completed: false,
          createdAtUtc: new Date().toISOString(),
        });
        tasks = [{ item: created, ownerId: session.username }, ...tasks];
        responseBuf = encodeGrpcWebResponse(CreateTaskResponseSchema, { task: created });
      } else if (url.endsWith("/ToggleTask")) {
        const req = decodeGrpcWebRequest(ToggleTaskRequestSchema, postBuf);
        const found = tasks.find((t) => t.item.id === req.id)!;
        const updated = create(TaskItemSchema, { ...found.item, completed: !found.item.completed });
        tasks = tasks.map((t) => (t.item.id === req.id ? { ...t, item: updated } : t));
        responseBuf = encodeGrpcWebResponse(ToggleTaskResponseSchema, { task: updated });
      } else if (url.endsWith("/DeleteTask")) {
        if (session.role !== "Admin") {
          responseBuf = encodeGrpcWebError(7, "Permission denied.");
        } else {
          const req = decodeGrpcWebRequest(DeleteTaskRequestSchema, postBuf);
          tasks = tasks.filter((t) => t.item.id !== req.id);
          responseBuf = encodeGrpcWebResponse(DeleteTaskResponseSchema, { deleted: true });
        }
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
  await expect(page.getByRole("heading", { name: "Sign in to Task Board" })).toBeVisible();

  // 1. Sign in as Member (alice) — can create & toggle, cannot delete
  await page.getByLabel("Username").fill("alice");
  await page.getByLabel("Password").fill("AlicePass123!");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as alice (Member)")).toBeVisible();

  if (isRealBackend) {
    const cookies = await context.cookies();
    const authCookie = cookies.find((c) => c.name === "tasks_auth");
    expect(authCookie).toBeDefined();
    expect(authCookie?.httpOnly).toBe(true);
  }

  const memberTitle = `Member Task ${Date.now()}`;
  await page.getByLabel("New task title").fill(memberTitle);
  await page.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByText(memberTitle)).toBeVisible();
  await expect(page.getByLabel(`Delete ${memberTitle}`)).toHaveCount(0);

  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Task Board" })).toBeVisible();

  // 2. Sign in as Admin — full CRUD including Delete
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("AdminPass123!");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as admin (Admin)")).toBeVisible();

  const adminTitle = `Admin E2E Task ${Date.now()}`;
  await page.getByLabel("New task title").fill(adminTitle);
  await page.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByText(adminTitle)).toBeVisible();

  const toggle = page.getByLabel(`Toggle ${adminTitle}`);
  await toggle.click();
  await expect(toggle).toBeChecked();

  await page.getByLabel(`Delete ${adminTitle}`).click();
  await expect(page.getByText(adminTitle)).not.toBeVisible();

  // Clean up member task as Admin so repeated runs stay clean
  await page.getByLabel(`Delete ${memberTitle}`).click();
  await expect(page.getByText(memberTitle)).not.toBeVisible();
});
