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
  TaskPriority,
  ToggleTaskRequestSchema,
  ToggleTaskResponseSchema,
  type TaskItem,
} from "../src/gen/tasks/v1/tasks_pb";
import {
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
} from "../src/gen/schedule/v1/events_pb";
import {
  decodeGrpcWebRequest,
  encodeGrpcWebError,
  encodeGrpcWebResponse,
} from "../src/mocks/grpcWebCodec";

test("Next.js Auth + Role Authorization + To-Do & Schedule CRUD flow", async ({ page, context }) => {
  const isRealBackend = process.env.E2E_REAL_BACKEND === "1";

  if (!isRealBackend) {
    let session: { username: string; role: "Member" | "Admin" } | null = null;
    let tasks: Array<{ item: TaskItem; ownerId: string }> = [];
    let events: EventItem[] = [];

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
        const q = req.search.trim().toLowerCase();
        const visible = tasks
          .filter((t) => session!.role === "Admin" || t.ownerId === session!.username)
          .filter((t) => req.includeCompleted || !t.item.completed)
          .filter((t) => !req.priorityFilter || t.item.priority === req.priorityFilter)
          .filter((t) => !q || t.item.title.toLowerCase().includes(q))
          .map((t) => t.item);
        responseBuf = encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: visible });
      } else if (url.endsWith("/CreateTask")) {
        const req = decodeGrpcWebRequest(CreateTaskRequestSchema, postBuf);
        const created = create(TaskItemSchema, {
          id: `e2e-${tasks.length + 1}`,
          title: req.title.trim(),
          completed: false,
          priority: req.priority || TaskPriority.MEDIUM,
          dueAtUtc: req.dueAtUtc,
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

    await page.route("**/schedule.v1.EventService/*", async (route) => {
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
      if (url.endsWith("/ListEvents")) {
        decodeGrpcWebRequest(ListEventsRequestSchema, postBuf);
        const visible = events.filter(
          (e) => session!.role === "Admin" || e.ownerId === session!.username
        );
        responseBuf = encodeGrpcWebResponse(ListEventsResponseSchema, { events: visible });
      } else if (url.endsWith("/CreateEvent")) {
        const req = decodeGrpcWebRequest(CreateEventRequestSchema, postBuf);
        const created = create(EventItemSchema, {
          id: `e2e-evt-${events.length + 1}`,
          title: req.title.trim(),
          description: req.description.trim(),
          location: req.location.trim(),
          startAtUtc: req.startAtUtc,
          endAtUtc: req.endAtUtc,
          ownerId: session.username,
          createdAtUtc: new Date().toISOString(),
        });
        events = [...events, created];
        responseBuf = encodeGrpcWebResponse(CreateEventResponseSchema, { event: created });
      } else if (url.endsWith("/UpdateEvent")) {
        const req = decodeGrpcWebRequest(UpdateEventRequestSchema, postBuf);
        const found = events.find((e) => e.id === req.id)!;
        const updated = create(EventItemSchema, {
          ...found,
          title: req.title.trim(),
          description: req.description.trim(),
          location: req.location.trim(),
          startAtUtc: req.startAtUtc,
          endAtUtc: req.endAtUtc,
        });
        events = events.map((e) => (e.id === req.id ? updated : e));
        responseBuf = encodeGrpcWebResponse(UpdateEventResponseSchema, { event: updated });
      } else if (url.endsWith("/DeleteEvent")) {
        if (session.role !== "Admin") {
          responseBuf = encodeGrpcWebError(7, "Permission denied.");
        } else {
          const req = decodeGrpcWebRequest(DeleteEventRequestSchema, postBuf);
          events = events.filter((e) => e.id !== req.id);
          responseBuf = encodeGrpcWebResponse(DeleteEventResponseSchema, { deleted: true });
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

  // 1. Sign in as Member (alice) via quick-fill chip — creates To-Do, cannot delete
  await page.getByRole("button", { name: "Member (alice)" }).click();
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as alice (Member)")).toBeVisible();

  if (isRealBackend) {
    const cookies = await context.cookies();
    const authCookie = cookies.find((c) => c.name === "tasks_auth");
    expect(authCookie).toBeDefined();
    expect(authCookie?.httpOnly).toBe(true);
  }

  const memberTitle = `Member Task ${Date.now()}`;
  await page.getByRole("button", { name: "New Task" }).click();
  await page.getByLabel("New task title").fill(memberTitle);
  await page.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByText(memberTitle)).toBeVisible();
  await expect(page.getByLabel(`Delete ${memberTitle}`)).toHaveCount(0);

  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Task Board" })).toBeVisible();

  // 2. Sign in as Admin — full To-Do + Schedule & Events CRUD
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("AdminPass123!");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as admin (Admin)")).toBeVisible();

  const adminTitle = `Admin E2E Task ${Date.now()}`;
  await page.getByRole("button", { name: "New Task" }).click();
  await page.getByLabel("New task title").fill(adminTitle);
  await page.getByLabel("Task priority").selectOption(String(TaskPriority.HIGH));
  await page.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByText(adminTitle)).toBeVisible();

  await page.getByLabel(`View task ${adminTitle}`).click();
  await expect(page.getByRole("heading", { name: "Task Details" })).toBeVisible();
  await page.getByRole("button", { name: "← Back to tasks" }).click();

  const toggle = page.getByLabel(`Toggle ${adminTitle}`);
  await toggle.click();
  await expect(toggle).toBeChecked();

  await page.getByLabel(`Delete ${adminTitle}`).click();
  await expect(page.getByText(adminTitle)).not.toBeVisible();

  await page.getByLabel(`Delete ${memberTitle}`).click();
  await expect(page.getByText(memberTitle)).not.toBeVisible();

  // Switch to Schedule & Events via cross-tab link
  await page.getByRole("button", { name: "View in schedule →" }).click();
  const eventTitle = `E2E Architecture Sync ${Date.now()}`;
  await page.getByRole("button", { name: "New Event" }).click();
  await page.getByLabel("Event title").fill(eventTitle);
  await page.getByLabel("Event location").fill("Room 101");
  await page.getByRole("button", { name: "Schedule Event" }).click();

  await expect(page.getByText(eventTitle)).toBeVisible();
  await expect(page.getByText("Room 101")).toBeVisible();

  // Unified search across Tasks & Events
  await page.getByLabel("Search tasks and events").fill(eventTitle);
  await expect(page.getByLabel("Unified search results")).toBeVisible();
  await page.getByLabel(`View event ${eventTitle}`).click();
  await expect(page.getByRole("heading", { name: "Event Details" })).toBeVisible();

  await page.getByRole("button", { name: "Edit Event" }).click();
  const updatedEventTitle = `${eventTitle} Updated`;
  await page.getByLabel("Event title").fill(updatedEventTitle);
  await page.getByRole("button", { name: "Save Event" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByText(updatedEventTitle)).toBeVisible();

  await page.getByLabel(`Delete event ${updatedEventTitle}`).click();
  await expect(page.getByText(updatedEventTitle)).not.toBeVisible();
});
