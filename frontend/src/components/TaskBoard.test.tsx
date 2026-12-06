import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { TaskPriority } from "@/gen/tasks/v1/tasks_pb";
import { TaskBoard } from "./TaskBoard";
import { resetMockEvents, resetMockSession, resetMockTasks } from "@/mocks/handlers";
import { server } from "@/mocks/server";

describe("TaskBoard (Vitest + RTL + MSW Auth, To-Do & Schedule gRPC-Web)", () => {
  it("renders sign-in form when unauthenticated and rejects invalid credentials", async () => {
    const user = userEvent.setup();
    resetMockSession(null);

    render(<TaskBoard />);
    expect(await screen.findByRole("heading", { name: "Sign in to Task Board" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter both username and password.");

    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid username or password.");
  });

  it("signs in as Member, enforces RBAC (no Delete button), and signs out", async () => {
    const user = userEvent.setup();
    resetMockSession(null);
    resetMockTasks([
      { id: "1", title: "Alice own task", completed: false, ownerId: "alice" },
      { id: "2", title: "Admin private task", completed: false, ownerId: "admin" },
    ]);

    render(<TaskBoard />);
    await screen.findByRole("heading", { name: "Sign in to Task Board" });

    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "AlicePass123!");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByText("Alice own task")).toBeInTheDocument();
    expect(screen.queryByText("Admin private task")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Delete Alice own task")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Task Board" })).toBeInTheDocument();
  });

  it("separates task create/view flows, debounces unified search, toggles, and deletes as Admin", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([
      { id: "1", title: "Low priority backlog", completed: false, ownerId: "admin", priority: TaskPriority.LOW },
    ]);
    resetMockEvents([
      {
        id: "evt-search-1",
        title: "Playwright Release Sync",
        description: "Walk through E2E results",
        location: "Teams",
        startAtUtc: "2026-12-15T10:00:00Z",
        endAtUtc: "2026-12-15T11:00:00Z",
        ownerId: "admin",
      },
    ]);

    render(<TaskBoard />);
    expect(await screen.findByText("Low priority backlog")).toBeInTheDocument();

    // Open separated Create Task flow
    await user.click(screen.getByRole("button", { name: "New Task" }));
    expect(await screen.findByRole("heading", { name: "Create New Task" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("New task title"), "Verify Playwright E2E");
    await user.selectOptions(screen.getByLabelText("Task priority"), String(TaskPriority.HIGH));
    await user.type(screen.getByLabelText("Due date"), "2026-12-15");
    await user.click(screen.getByRole("button", { name: "Add Task" }));

    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();
    expect(screen.getByText("Due 2026-12-15")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by priority"), String(TaskPriority.HIGH));
    await waitFor(() => {
      expect(screen.queryByText("Low priority backlog")).not.toBeInTheDocument();
    });
    await user.selectOptions(screen.getByLabelText("Filter by priority"), String(TaskPriority.UNSPECIFIED));

    // Unified search finds BOTH task and event together
    await user.type(screen.getByLabelText("Search tasks and events"), "Playwright");
    expect(await screen.findByLabelText("Unified search results")).toBeInTheDocument();
    expect(await screen.findByText("Tasks (1)")).toBeInTheDocument();
    expect(screen.getByText("Verify Playwright E2E")).toBeInTheDocument();
    expect(screen.getByText("Playwright Release Sync")).toBeInTheDocument();
    expect(screen.getByText("Events (1)")).toBeInTheDocument();

    const toggleInSearch = screen.getByLabelText("Toggle Verify Playwright E2E");
    await user.click(toggleInSearch);
    await waitFor(() => expect(toggleInSearch).toBeChecked());

    // Inspect task detail view directly from unified search
    await user.click(screen.getByLabelText("View task Verify Playwright E2E"));
    expect(await screen.findByRole("heading", { name: "Task Details" })).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "← Back to tasks" }));

    // Clear unified search and delete task
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(screen.getByLabelText("Show completed tasks"));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });

    await user.click(screen.getByLabelText("Show completed tasks"));
    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete Verify Playwright E2E"));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });
  });

  it("separates schedule view, create, edit, and deletes events", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockEvents([]);

    render(<TaskBoard />);
    await user.click(await screen.findByRole("tab", { name: "Schedule & Events" }));

    expect(await screen.findByText("No events scheduled yet. Use New Event above to schedule one!")).toBeInTheDocument();

    // Open separated Create Event flow
    await user.click(screen.getByRole("button", { name: "New Event" }));
    expect(await screen.findByRole("heading", { name: "Schedule New Event" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Schedule Event" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter an event title.");

    await user.type(screen.getByLabelText("Event title"), "Bad Event");
    await user.clear(screen.getByLabelText("Start time"));
    await user.type(screen.getByLabelText("Start time"), "2026-12-10T09:00");
    await user.clear(screen.getByLabelText("End time"));
    await user.type(screen.getByLabelText("End time"), "2026-12-10T08:00");
    await user.click(screen.getByRole("button", { name: "Schedule Event" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Event end time must be after start time.");

    await user.clear(screen.getByLabelText("Event title"));
    await user.type(screen.getByLabelText("Event title"), "Q1 Architecture Review");
    await user.type(screen.getByLabelText("Event location"), "Room 4A");
    await user.type(screen.getByLabelText("Event description"), "Review MSSQL & Redis scaling");
    await user.clear(screen.getByLabelText("End time"));
    await user.type(screen.getByLabelText("End time"), "2026-12-10T10:30");
    await user.click(screen.getByRole("button", { name: "Schedule Event" }));

    expect(await screen.findByText("Q1 Architecture Review")).toBeInTheDocument();
    expect(screen.getByText("Room 4A")).toBeInTheDocument();
    expect(screen.getByText("1h 30m")).toBeInTheDocument();

    // Separated View -> Edit flow
    await user.click(screen.getByLabelText("View event Q1 Architecture Review"));
    expect(await screen.findByRole("heading", { name: "Event Details" })).toBeInTheDocument();
    expect(screen.getByText("Review MSSQL & Redis scaling")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit Event" }));
    expect(await screen.findByRole("heading", { name: "Edit Event" })).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Event title"));
    await user.type(screen.getByLabelText("Event title"), "Q1 Architecture Review v2");
    await user.click(screen.getByRole("button", { name: "Save Event" }));
    expect(await screen.findByText("Q1 Architecture Review v2")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete event Q1 Architecture Review v2"));
    expect(await screen.findByText("No events scheduled yet. Use New Event above to schedule one!")).toBeInTheDocument();
  });

  it("redirects smoothly to Sign In when session expires mid-session", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "alice", role: "Member" });
    resetMockTasks([{ id: "1", title: "Active item", completed: false, ownerId: "alice" }]);

    render(<TaskBoard />);
    expect(await screen.findByText("Active item")).toBeInTheDocument();

    resetMockSession(null);
    await user.click(screen.getByLabelText("Toggle Active item"));

    expect(await screen.findByRole("heading", { name: "Sign in to Task Board" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Your session expired. Please sign in again.");
  });

  it("validates empty task input and surfaces server gRPC errors", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([{ id: "stale-1", title: "Stale item", completed: false, ownerId: "admin" }]);

    render(<TaskBoard />);
    expect(await screen.findByText("Stale item")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New Task" }));
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a task title.");

    await user.type(screen.getByLabelText("New task title"), "x".repeat(121));
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Task title cannot exceed 120 characters.");

    await user.click(screen.getByRole("button", { name: "← Back to tasks" }));
    const toggle = await screen.findByLabelText("Toggle Stale item");
    resetMockTasks([]);
    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent("Task 'stale-1' was not found.");
  });

  it("renders alerts when ListTasks, DeleteTask, or DeleteEvent fail", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([{ id: "del-1", title: "Delete failure item", completed: false, ownerId: "admin" }]);
    resetMockEvents([
      {
        id: "evt-fail",
        title: "Event Delete Failure",
        startAtUtc: "2026-12-10T09:00:00Z",
        endAtUtc: "2026-12-10T10:00:00Z",
        ownerId: "admin",
      },
    ]);

    render(<TaskBoard />);
    const deleteBtn = await screen.findByLabelText("Delete Delete failure item");

    server.use(
      http.post("*/tasks.v1.TaskService/DeleteTask", () => HttpResponse.error())
    );
    await user.click(deleteBtn);
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole("button", { name: "New Task" }));
    server.use(
      http.post("*/tasks.v1.TaskService/ListTasks", () => HttpResponse.error())
    );
    await user.type(screen.getByLabelText("New task title"), "Triggers refresh failure");
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole("tab", { name: "Schedule & Events" }));
    const deleteEvtBtn = await screen.findByLabelText("Delete event Event Delete Failure");

    server.use(
      http.post("*/schedule.v1.EventService/DeleteEvent", () => HttpResponse.error())
    );
    await user.click(deleteEvtBtn);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("surfaces session check, login server, and sign-out failures", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/auth/session", () => new HttpResponse(null, { status: 500 }))
    );

    render(<TaskBoard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Session check failed (500)");

    server.use(
      http.post("*/auth/login", () => new HttpResponse(null, { status: 503 }))
    );
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "AlicePass123!");
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in failed (503)");

    server.resetHandlers();
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    await screen.findByRole("button", { name: "Sign Out" });

    server.use(
      http.post("*/auth/logout", () => new HttpResponse(null, { status: 500 }))
    );
    await user.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign out failed (500)");
  });

  it("supports quick-fill sign-in, password toggle, focus category cards, due shortcuts, and cross-tab navigation", async () => {
    const user = userEvent.setup();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowIso = tomorrow.toISOString();

    resetMockSession(null);
    resetMockTasks([
      {
        id: "cat-1",
        title: "Critical deployment check",
        completed: false,
        ownerId: "admin",
        priority: TaskPriority.HIGH,
        dueAtUtc: tomorrowIso,
      },
      {
        id: "cat-2",
        title: "Completed cleanup",
        completed: true,
        ownerId: "admin",
        priority: TaskPriority.LOW,
      },
    ]);
    resetMockEvents([]);

    render(<TaskBoard />);
    await screen.findByRole("heading", { name: "Sign in to Task Board" });

    await user.click(screen.getByRole("button", { name: "Admin (admin)" }));
    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show secret" }));
    expect(passwordInput).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide secret" }));
    expect(passwordInput).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByRole("heading", { name: "Hello, admin" })).toBeInTheDocument();
    expect(await screen.findByText("50% (1/2)")).toBeInTheDocument();

    // Category "+" opens Create New Task with High priority preselected
    await user.click(screen.getByRole("button", { name: "Quick add High Focus task" }));
    expect(await screen.findByRole("heading", { name: "Create New Task" })).toBeInTheDocument();
    expect(screen.getByLabelText("Task priority")).toHaveValue(String(TaskPriority.HIGH));

    await user.click(screen.getByRole("button", { name: "Tomorrow" }));
    await user.type(screen.getByLabelText("New task title"), "Urgent verification");
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Task added.");
    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Status chips & category filter + Reset filters
    await user.click(screen.getByRole("button", { name: "Active only" }));
    await waitFor(() => {
      expect(screen.queryByText("Completed cleanup")).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Due soon" }));
    expect(screen.getByText("Critical deployment check")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^High Focus/ }));
    await user.click(screen.getByRole("button", { name: /^Low Backlog/ }));
    expect(await screen.findByText("No tasks match the current filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(await screen.findByText("Completed cleanup")).toBeInTheDocument();

    // Cross-tab navigation -> Schedule, Create Event, day strip filter, unified search Edit jump
    await user.click(screen.getByRole("button", { name: "View in schedule →" }));
    expect(await screen.findByText("Weekly Schedule")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New Event" }));
    await user.click(screen.getByRole("button", { name: "Tomorrow 9 AM" }));
    await user.click(screen.getByRole("button", { name: "30m" }));
    await user.type(screen.getByLabelText("Event title"), "Morning Standup");
    await user.click(screen.getByRole("button", { name: "Schedule Event" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Event scheduled.");
    await user.click(screen.getByRole("button", { name: "Dismiss schedule notification" }));

    const dayButtons = screen.getAllByRole("button", { name: /^Filter schedule / });
    await user.click(dayButtons[0]);
    expect(await screen.findByText(/No events scheduled for/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all dates" }));
    expect(await screen.findByText("Morning Standup")).toBeInTheDocument();

    // Unified search finds event and lets user jump directly into Edit Event flow
    await user.type(screen.getByLabelText("Search tasks and events"), "Standup");
    expect(await screen.findByLabelText("Unified search results")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Edit event Morning Standup"));
    expect(await screen.findByRole("heading", { name: "Edit Event" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "← Back to tasks" }));
    expect(await screen.findByText("Focus Categories")).toBeInTheDocument();
  });
});
