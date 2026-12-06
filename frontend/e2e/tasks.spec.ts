import { expect, test } from "@playwright/test";
import { create } from "@bufbuild/protobuf";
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
} from "../src/gen/tasks/v1/tasks_pb";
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
        const fromMs = req.fromUtc ? new Date(req.fromUtc).getTime() : null;
        const toMs = req.toUtc ? new Date(req.toUtc).getTime() : null;
        const visible = tasks
          .filter((t) => session!.role === "Admin" || t.ownerId === session!.username)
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
        responseBuf = encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: visible });
      } else if (url.endsWith("/ArchiveTask")) {
        const req = decodeGrpcWebRequest(ArchiveTaskRequestSchema, postBuf);
        const found = tasks.find((t) => t.item.id === req.id)!;
        const updated = create(TaskItemSchema, {
          ...found.item,
          archivedAtUtc: req.archived ? new Date().toISOString() : "",
        });
        tasks = tasks.map((t) => (t.item.id === req.id ? { ...t, item: updated } : t));
        responseBuf = encodeGrpcWebResponse(ArchiveTaskResponseSchema, { task: updated });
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
        const req = decodeGrpcWebRequest(ListEventsRequestSchema, postBuf);
        const fromMs = req.fromUtc ? new Date(req.fromUtc).getTime() : null;
        const toMs = req.toUtc ? new Date(req.toUtc).getTime() : null;
        const visible = events
          .filter((e) => session!.role === "Admin" || e.ownerId === session!.username)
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
        responseBuf = encodeGrpcWebResponse(ListEventsResponseSchema, { events: visible });
      } else if (url.endsWith("/ArchiveEvent")) {
        const req = decodeGrpcWebRequest(ArchiveEventRequestSchema, postBuf);
        const found = events.find((e) => e.id === req.id)!;
        const updated = create(EventItemSchema, {
          ...found,
          archivedAtUtc: req.archived ? new Date().toISOString() : "",
        });
        events = events.map((e) => (e.id === req.id ? updated : e));
        responseBuf = encodeGrpcWebResponse(ArchiveEventResponseSchema, { event: updated });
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
  await expect(page.getByRole("heading", { name: "Nudge", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in to Nudge" })).toBeVisible();

  // 1. Sign in as Member (alice) via quick-fill chip — lands on Dashboard, creates To-Do via Drawer
  await page.getByRole("button", { name: "Member (alice)" }).click();
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as alice (Member)")).toBeVisible();
  await expect(page.getByLabel("Dashboard overview")).toBeVisible();

  if (isRealBackend) {
    const cookies = await context.cookies();
    const authCookie = cookies.find((c) => c.name === "tasks_auth");
    expect(authCookie).toBeDefined();
    expect(authCookie?.httpOnly).toBe(true);
  }

  const memberTitle = `Member Task ${Date.now()}`;
  await page.getByRole("button", { name: "New Task" }).click();
  const memberDialog = page.getByRole("dialog");
  await memberDialog.getByLabel("New task title").fill(memberTitle);
  await memberDialog.getByRole("button", { name: "Add Task" }).click();

  const nav = page.getByRole("navigation", { name: "Workspace navigation" });

  await nav.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByText(memberTitle)).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Hello,/ })).toHaveCount(0);
  await expect(page.getByLabel(`Delete ${memberTitle}`)).toHaveCount(0);

  await nav.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Nudge" })).toBeVisible();

  // 2. Sign in as Admin — Dashboard, Profile Management, Tasks & Events Drawers, Unified Search
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("AdminPass123!");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Signed in as admin (Admin)")).toBeVisible();
  await expect(page.getByLabel("Dashboard overview")).toBeVisible();

  // Verify Profile Management nav view + About & Activity dialog
  await nav.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("button", { name: "About & Activity" }).click();
  const aboutDialog = page.getByRole("dialog");
  await expect(aboutDialog.getByRole("heading", { name: "About Nudge" })).toBeVisible();
  await expect(aboutDialog.getByText("task-event-manager-flow", { exact: true })).toBeVisible();
  await aboutDialog.getByRole("button", { name: "Close drawer" }).click();

  await page.getByLabel("Display name").fill("Admin Lead");
  await page.getByRole("button", { name: "Save Profile" }).click();
  await nav.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hello, Admin Lead" })).toBeVisible();
  await nav.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("button", { name: "Reset Defaults" }).click();

  // Switch to Tasks nav page & exercise Create/View Drawers + Delete
  await nav.getByRole("button", { name: "Tasks", exact: true }).click();
  const adminTitle = `Admin E2E Task ${Date.now()}`;
  await page.getByRole("button", { name: "New Task" }).click();
  const taskDialog = page.getByRole("dialog");
  await taskDialog.getByLabel("New task title").fill(adminTitle);
  await taskDialog.getByLabel("Task priority").selectOption(String(TaskPriority.HIGH));
  await taskDialog.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByText(adminTitle)).toBeVisible();

  await page.getByLabel(`View task ${adminTitle}`).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Task Details" })).toBeVisible();
  await page.getByRole("button", { name: "Close drawer" }).click();

  const toggle = page.getByLabel(`Toggle ${adminTitle}`);
  await toggle.click();
  await expect(toggle).toBeChecked();

  await page.getByLabel(`Delete ${adminTitle}`).click();
  await expect(page.getByText(adminTitle)).not.toBeVisible();

  await page.getByLabel(`Delete ${memberTitle}`).click();
  await expect(page.getByText(memberTitle)).not.toBeVisible();

  // Switch to Events nav page & exercise Create/Search/View/Edit Drawers + Delete
  await nav.getByRole("button", { name: "Events", exact: true }).click();
  const eventTitle = `E2E Architecture Sync ${Date.now()}`;
  await page.getByRole("button", { name: "New Event" }).click();
  const evtDialog = page.getByRole("dialog");
  await evtDialog.getByLabel("Event title").fill(eventTitle);
  await evtDialog.getByLabel("Event location").fill("Room 101");
  await evtDialog.getByRole("button", { name: "Schedule Event" }).click();

  await expect(page.getByText(eventTitle)).toBeVisible();
  await expect(page.getByText("Room 101")).toBeVisible();

  // Unified search across Tasks & Events
  await page.getByLabel("Search tasks and events").fill(eventTitle);
  await expect(page.getByLabel("Unified search results")).toBeVisible();
  await page.getByLabel(`View event ${eventTitle}`).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Event Details" })).toBeVisible();

  await page.getByRole("dialog").getByRole("button", { name: "Edit Event" }).click();
  const updatedEventTitle = `${eventTitle} Updated`;
  await page.getByRole("dialog").getByLabel("Event title").fill(updatedEventTitle);
  await page.getByRole("dialog").getByRole("button", { name: "Save Event" }).click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByText(updatedEventTitle)).toBeVisible();

  // Archive event -> open 2-Month Archive History -> restore -> delete
  await page.getByLabel(`Archive event ${updatedEventTitle}`).click();
  await expect(page.getByText(updatedEventTitle)).not.toBeVisible();

  await page.getByRole("button", { name: "History (2 mo)" }).click();
  await expect(page.getByLabel("Archive history", { exact: true })).toBeVisible();
  await expect(page.getByText(updatedEventTitle)).toBeVisible();
  await page.getByLabel(`Restore event ${updatedEventTitle}`).click();
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(page.getByText(updatedEventTitle)).toBeVisible();

  await page.getByLabel(`Delete event ${updatedEventTitle}`).click();
  await expect(page.getByText(updatedEventTitle)).not.toBeVisible();
});

test("Multi-device responsive layout across Mobile (320/375), Tablet (768), and Desktop (1280)", async ({ page }) => {
  const isRealBackend = process.env.E2E_REAL_BACKEND === "1";

  if (!isRealBackend) {
    const sampleTask = create(TaskItemSchema, {
      id: "resp-t1",
      title: "Responsive task title with long-identifier-segment-verification",
      completed: false,
      priority: TaskPriority.HIGH,
      dueAtUtc: "2026-12-20T17:00:00Z",
      createdAtUtc: new Date().toISOString(),
    });
    const sampleEvent = create(EventItemSchema, {
      id: "resp-e1",
      title: "Cross-device schedule review",
      description: "Verify week strip horizontal scroll isolation",
      location: "Conference Room B",
      startAtUtc: new Date(Date.now() + 3600_000).toISOString(),
      endAtUtc: new Date(Date.now() + 7200_000).toISOString(),
      ownerId: "admin",
      createdAtUtc: new Date().toISOString(),
    });

    await page.route("**/api/auth/*", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/session")) {
        await route.fulfill({
          status: 200,
          json: { authenticated: true, user: { username: "admin", role: "Admin" } },
        });
        return;
      }
      await route.fallback();
    });

    await page.route("**/tasks.v1.TaskService/*", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/grpc-web+proto" },
        body: Buffer.from(encodeGrpcWebResponse(ListTasksResponseSchema, { tasks: [sampleTask] })),
      });
    });

    await page.route("**/schedule.v1.EventService/*", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "application/grpc-web+proto" },
        body: Buffer.from(encodeGrpcWebResponse(ListEventsResponseSchema, { events: [sampleEvent] })),
      });
    });
  } else {
    await page.goto("/");
    await page.getByLabel("Username").fill("admin");
    await page.getByLabel("Password").fill("AdminPass123!");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByLabel("Dashboard overview")).toBeVisible();
  }

  if (!isRealBackend) {
    await page.goto("/");
    await expect(page.getByLabel("Dashboard overview")).toBeVisible();
  }

  const nav = page.getByRole("navigation", { name: "Workspace navigation" });

  for (const vp of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    for (const viewName of ["Dashboard", "Tasks", "Events", "Profile"] as const) {
      await nav.getByRole("button", { name: viewName, exact: true }).click({ force: true });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow, `Horizontal overflow at ${vp.width}px on ${viewName}`).toBe(false);
    }

    if (vp.width <= 768) {
      const navBox = await nav.boundingBox();
      expect(navBox).not.toBeNull();
      expect(navBox!.y + navBox!.height).toBeGreaterThanOrEqual(vp.height - 4);
    }
  }
});
