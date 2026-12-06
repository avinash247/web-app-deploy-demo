import { describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { TaskPriority } from "@/gen/tasks/v1/tasks_pb";
import { TaskBoard } from "./TaskBoard";
import { resetMockEvents, resetMockSession, resetMockTasks } from "@/mocks/handlers";
import { server } from "@/mocks/server";

describe("TaskBoard (Dashboard Nav, Drawers, Profile & Unified Search)", () => {
  it("renders sign-in form when unauthenticated and rejects invalid credentials", async () => {
    const user = userEvent.setup();
    resetMockSession(null);

    render(<TaskBoard />);
    expect(await screen.findByRole("heading", { name: "Sign in to Nudge" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter both username and password.");

    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid username or password.");
  });

  it("signs in as Member onto Dashboard, switches to Tasks nav, enforces RBAC, and signs out", async () => {
    const user = userEvent.setup();
    resetMockSession(null);
    resetMockTasks([
      { id: "1", title: "Alice own task", completed: false, ownerId: "alice" },
      { id: "2", title: "Admin private task", completed: false, ownerId: "admin" },
    ]);
    resetMockEvents([]);

    render(<TaskBoard />);
    await screen.findByRole("heading", { name: "Sign in to Nudge" });

    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "AlicePass123!");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByLabelText("Dashboard overview")).toBeInTheDocument();
    expect(await screen.findByText("Alice own task")).toBeInTheDocument();
    expect(screen.queryByText("Admin private task")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tasks" }));
    expect(await screen.findByLabelText("To-Do tasks")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Hello,/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Delete Alice own task")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Nudge" })).toBeInTheDocument();
  });

  it("creates via Task Drawer, debounces unified search across Tasks & Events, inspects View Drawer, and deletes as Admin", async () => {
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
    await user.click(await screen.findByRole("button", { name: "Tasks" }));
    expect(await screen.findByText("Low priority backlog")).toBeInTheDocument();

    // Open Create Task Drawer and test Escape key closing + reopen
    await user.click(screen.getByRole("button", { name: "New Task" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Create New Task" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New Task" }));
    const createDialog = await screen.findByRole("dialog");
    await user.type(within(createDialog).getByLabelText("New task title"), "Verify Playwright E2E");
    await user.selectOptions(within(createDialog).getByLabelText("Task priority"), String(TaskPriority.HIGH));
    await user.type(within(createDialog).getByLabelText("Due date"), "2026-12-15");
    await user.click(within(createDialog).getByRole("button", { name: "Add Task" }));

    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();
    expect(screen.getByText("Due 2026-12-15")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^High Focus/ }));
    await waitFor(() => {
      expect(screen.queryByText("Low priority backlog")).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /^High Focus/ }));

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

    // Open Task Details Drawer from unified search
    await user.click(screen.getByLabelText("View task Verify Playwright E2E"));
    const detailDialog = await screen.findByRole("dialog");
    expect(within(detailDialog).getByRole("heading", { name: "Task Details" })).toBeInTheDocument();
    expect(within(detailDialog).getByText("Completed")).toBeInTheDocument();
    await user.click(within(detailDialog).getByRole("button", { name: "Close drawer" }));

    // Clear unified search and verify Active-only chip + Admin delete on Tasks view
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(screen.getByRole("button", { name: "Active only" }));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "All" }));
    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete Verify Playwright E2E"));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });
  });

  it("manages Schedule Events via Events nav page and Create/View/Edit Drawers", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([]);
    resetMockEvents([]);

    render(<TaskBoard />);
    await user.click(await screen.findByRole("button", { name: "Events" }));

    expect(await screen.findByText("No events scheduled yet. Use New Event above to schedule one!")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New Event" }));
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByRole("heading", { name: "Schedule New Event" })).toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: "Schedule Event" }));
    expect(within(drawer).getByRole("alert")).toHaveTextContent("Please enter an event title.");

    await user.type(within(drawer).getByLabelText("Event title"), "Bad Event");
    await user.clear(within(drawer).getByLabelText("Start time"));
    await user.type(within(drawer).getByLabelText("Start time"), "2026-12-10T09:00");
    await user.clear(within(drawer).getByLabelText("End time"));
    await user.type(within(drawer).getByLabelText("End time"), "2026-12-10T08:00");
    await user.click(within(drawer).getByRole("button", { name: "Schedule Event" }));
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("Event end time must be after start time.");

    await user.clear(within(drawer).getByLabelText("Event title"));
    await user.type(within(drawer).getByLabelText("Event title"), "Q1 Architecture Review");
    await user.type(within(drawer).getByLabelText("Event location"), "Room 4A");
    await user.type(within(drawer).getByLabelText("Event description"), "Review MSSQL & Redis scaling");
    await user.clear(within(drawer).getByLabelText("End time"));
    await user.type(within(drawer).getByLabelText("End time"), "2026-12-10T10:30");
    await user.click(within(drawer).getByRole("button", { name: "Schedule Event" }));

    expect(await screen.findByText("Q1 Architecture Review")).toBeInTheDocument();
    expect(screen.getByText("Room 4A")).toBeInTheDocument();
    expect(screen.getByText("1h 30m")).toBeInTheDocument();

    // Open Event Details Drawer -> Edit Event Drawer
    await user.click(screen.getByLabelText("View event Q1 Architecture Review"));
    const detailDrawer = await screen.findByRole("dialog");
    expect(within(detailDrawer).getByRole("heading", { name: "Event Details" })).toBeInTheDocument();
    expect(within(detailDrawer).getByText("Review MSSQL & Redis scaling")).toBeInTheDocument();

    await user.click(within(detailDrawer).getByRole("button", { name: "Edit Event" }));
    const editDrawer = await screen.findByRole("dialog");
    expect(within(editDrawer).getByRole("heading", { name: "Edit Event" })).toBeInTheDocument();
    await user.clear(within(editDrawer).getByLabelText("Event title"));
    await user.type(within(editDrawer).getByLabelText("Event title"), "Q1 Architecture Review v2");
    await user.click(within(editDrawer).getByRole("button", { name: "Save Event" }));
    expect(await screen.findByText("Q1 Architecture Review v2")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete event Q1 Architecture Review v2"));
    expect(await screen.findByText("No events scheduled yet. Use New Event above to schedule one!")).toBeInTheDocument();
  });

  it("redirects smoothly to Sign In when session expires mid-session", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "alice", role: "Member" });
    resetMockTasks([{ id: "1", title: "Active item", completed: false, ownerId: "alice" }]);
    resetMockEvents([]);

    render(<TaskBoard />);
    expect(await screen.findByText("Active item")).toBeInTheDocument();

    resetMockSession(null);
    await user.click(screen.getByLabelText("Toggle Active item"));

    expect(await screen.findByRole("heading", { name: "Sign in to Nudge" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Your session expired. Please sign in again.");
  });

  it("validates empty task input and surfaces server gRPC errors inside Drawer", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([{ id: "stale-1", title: "Stale item", completed: false, ownerId: "admin" }]);
    resetMockEvents([]);

    render(<TaskBoard />);
    expect(await screen.findByText("Stale item")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New Task" }));
    const drawer = await screen.findByRole("dialog");
    await user.click(within(drawer).getByRole("button", { name: "Add Task" }));
    expect(within(drawer).getByRole("alert")).toHaveTextContent("Please enter a task title.");

    await user.type(within(drawer).getByLabelText("New task title"), "x".repeat(121));
    await user.click(within(drawer).getByRole("button", { name: "Add Task" }));
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("Task title cannot exceed 120 characters.");

    await user.click(within(drawer).getByRole("button", { name: "Cancel" }));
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
    await user.click(await screen.findByRole("button", { name: "Tasks" }));
    const deleteBtn = await screen.findByLabelText("Delete Delete failure item");

    server.use(
      http.post("*/tasks.v1.TaskService/DeleteTask", () => HttpResponse.error())
    );
    await user.click(deleteBtn);
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole("button", { name: "New Task" }));
    const drawer = await screen.findByRole("dialog");
    server.use(
      http.post("*/tasks.v1.TaskService/ListTasks", () => HttpResponse.error())
    );
    await user.type(within(drawer).getByLabelText("New task title"), "Triggers refresh failure");
    await user.click(within(drawer).getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole("button", { name: "Events" }));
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

  it("supports holistic Dashboard, Profile management, Drawers, and Unified Search", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    resetMockSession(null);
    resetMockTasks([
      {
        id: "cat-1",
        title: "Critical deployment check",
        completed: false,
        ownerId: "admin",
        priority: TaskPriority.HIGH,
        dueAtUtc: tomorrow.toISOString(),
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
    await screen.findByRole("heading", { name: "Sign in to Nudge" });

    // Quick-fill & password visibility toggle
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

    // Holistic Dashboard quick-add '+' opens Create Task Drawer with High preset
    await user.click(screen.getByRole("button", { name: "Quick add High Focus task" }));
    const taskDrawer = await screen.findByRole("dialog");
    expect(within(taskDrawer).getByLabelText("Task priority")).toHaveValue(String(TaskPriority.HIGH));
    await user.click(within(taskDrawer).getByRole("button", { name: "Tomorrow" }));
    await user.type(within(taskDrawer).getByLabelText("New task title"), "Urgent verification");
    await user.click(within(taskDrawer).getByRole("button", { name: "Add Task" }));

    // Open Tasks nav page, check notification toast dismiss & filters
    await user.click(screen.getByRole("button", { name: "Tasks" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Task added.");
    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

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

    await user.selectOptions(screen.getByLabelText("Sort tasks"), "priority");
    await user.selectOptions(screen.getByLabelText("Sort tasks"), "due");

    // Navigate back to Dashboard and create an Event via Dashboard preview
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(await screen.findByLabelText("Dashboard overview")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New Event" }));
    const evtDrawer = await screen.findByRole("dialog");
    await user.click(within(evtDrawer).getByRole("button", { name: "Tomorrow 9 AM" }));
    await user.click(within(evtDrawer).getByRole("button", { name: "30m" }));
    await user.type(within(evtDrawer).getByLabelText("Event title"), "Morning Standup");
    await user.click(within(evtDrawer).getByRole("button", { name: "Schedule Event" }));
    expect(await screen.findByText("Morning Standup")).toBeInTheDocument();

    // Navigate to Events view & test week strip + scope filters (No Hello banner on Events)
    await user.click(screen.getByRole("button", { name: "Events" }));
    expect(screen.queryByRole("heading", { name: /^Hello,/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Past" }));
    expect(await screen.findByText("No events match this schedule filter.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all dates" }));
    await user.click(screen.getByRole("button", { name: "Upcoming" }));
    expect(await screen.findByText("Morning Standup")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All Events" }));

    const dayButtons = await screen.findAllByRole("button", { name: /^Filter schedule / });
    await user.click(dayButtons[0]);
    expect(await screen.findByText(/No events scheduled for/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all dates" }));

    // Unified search -> Edit Event Drawer
    await user.type(screen.getByLabelText("Search tasks and events"), "Standup");
    expect(await screen.findByLabelText("Unified search results")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Edit event Morning Standup"));
    const editStandupDrawer = await screen.findByRole("dialog");
    expect(within(editStandupDrawer).getByRole("heading", { name: "Edit Event" })).toBeInTheDocument();
    await user.click(within(editStandupDrawer).getByRole("button", { name: "Cancel" }));

    // Profile management nav page: About & Activity dialog + update display name + reset
    await user.click(screen.getByRole("button", { name: "Profile" }));
    expect(await screen.findByLabelText("Profile management")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Hello,/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "About & Activity" }));
    const aboutDialog = await screen.findByRole("dialog");
    expect(within(aboutDialog).getByRole("heading", { name: "About Nudge" })).toBeInTheDocument();
    expect(within(aboutDialog).getByText("task-event-manager-flow")).toBeInTheDocument();
    await user.click(within(aboutDialog).getByRole("button", { name: "Close drawer" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Display name"));
    await user.type(screen.getByLabelText("Display name"), "Principal Lead");
    await user.type(screen.getByLabelText("Role or focus title"), "Architecture Owner");
    await user.selectOptions(screen.getByLabelText("Default event duration"), "30");
    await user.click(screen.getByRole("button", { name: "Save Profile" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Profile preferences saved.");
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(await screen.findByRole("heading", { name: "Hello, Principal Lead" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("button", { name: "Reset Defaults" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Profile reset to defaults.");
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(await screen.findByRole("heading", { name: "Hello, admin" })).toBeInTheDocument();
  }, 15_000);

  it("exercises Dashboard preview actions, Drawer mutations, and Profile preference persistence", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([
      {
        id: "dash-t1",
        title: "Dashboard inspected task",
        completed: false,
        ownerId: "admin",
        priority: TaskPriority.HIGH,
      },
    ]);
    resetMockEvents([
      {
        id: "dash-e1",
        title: "Dashboard kickoff sync",
        description: "Align architecture",
        location: "Main Hall",
        startAtUtc: "2026-12-16T09:00:00Z",
        endAtUtc: "2026-12-16T10:00:00Z",
        ownerId: "admin",
      },
    ]);

    const { unmount } = render(<TaskBoard />);
    expect(await screen.findByLabelText("Dashboard overview")).toBeInTheDocument();
    expect(await screen.findByText("Dashboard inspected task")).toBeInTheDocument();
    expect(screen.getByText("Dashboard kickoff sync")).toBeInTheDocument();

    // Dashboard -> View task Drawer -> Mark Completed -> Delete Task
    await user.click(screen.getByLabelText("View task Dashboard inspected task"));
    const taskDialog = await screen.findByRole("dialog");
    await user.click(within(taskDialog).getByRole("button", { name: "Mark Completed" }));
    await waitFor(() => {
      expect(within(taskDialog).getByRole("button", { name: "Mark Active" })).toBeInTheDocument();
    });
    await user.click(within(taskDialog).getByRole("button", { name: "Delete Task" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Dashboard -> View event Drawer -> Delete Event
    await user.click(screen.getByLabelText("View event Dashboard kickoff sync"));
    const evtDialog = await screen.findByRole("dialog");
    await user.click(within(evtDialog).getByRole("button", { name: "Delete Event" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Dashboard category filter card & navigation links
    await user.click(screen.getByRole("button", { name: /^High Focus/ }));
    expect(await screen.findByLabelText("To-Do tasks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View in schedule →" }));
    expect(await screen.findByLabelText("Schedule and events")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "← Back to tasks" }));
    expect(await screen.findByLabelText("To-Do tasks")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "All tasks →" }));
    expect(await screen.findByLabelText("To-Do tasks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "View in schedule →" }));
    expect(await screen.findByLabelText("Schedule and events")).toBeInTheDocument();

    // Save custom Profile preferences (defaultView = "tasks", defaultPriority = HIGH, duration = 90)
    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.selectOptions(screen.getByLabelText("Default landing view"), "tasks");
    await user.selectOptions(screen.getByLabelText("Default task priority"), String(TaskPriority.HIGH));
    await user.selectOptions(screen.getByLabelText("Default event duration"), "90");
    await user.click(screen.getByLabelText("Show completed tasks by default"));
    await user.click(screen.getByRole("button", { name: "Save Profile" }));
    await user.click(screen.getByRole("button", { name: "Dismiss profile notification" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Nav bar Quick create (+) lets user switch between Task and Event creation
    await user.click(screen.getByRole("button", { name: "Quick create" }));
    const quickDialog = await screen.findByRole("dialog");
    expect(within(quickDialog).getByRole("heading", { name: "Create New Task" })).toBeInTheDocument();
    await user.click(within(quickDialog).getByRole("button", { name: "Event" }));
    expect(within(quickDialog).getByRole("heading", { name: "Schedule New Event" })).toBeInTheDocument();
    await user.click(within(quickDialog).getByRole("button", { name: "Task" }));
    expect(within(quickDialog).getByRole("heading", { name: "Create New Task" })).toBeInTheDocument();
    await user.click(within(quickDialog).getByRole("button", { name: "Close drawer" }));

    // Re-mount verifies saved localStorage preferences load on session restore
    unmount();
    render(<TaskBoard />);
    expect(await screen.findByLabelText("To-Do tasks")).toBeInTheDocument();
  });

  it("archives and restores tasks and events across the 2-month History view", async () => {
    const user = userEvent.setup();
    const olderArchivedIso = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    resetMockSession({ username: "alice", role: "Member" });
    resetMockTasks([
      {
        id: "arch-t1",
        title: "Active Q4 checklist",
        completed: true,
        ownerId: "alice",
        priority: TaskPriority.HIGH,
      },
      {
        id: "arch-t2",
        title: "Old October sprint item",
        completed: true,
        ownerId: "alice",
        priority: TaskPriority.LOW,
        archivedAtUtc: olderArchivedIso,
      },
    ]);
    resetMockEvents([
      {
        id: "arch-e1",
        title: "Retrospective session",
        description: "End of milestone review",
        location: "Room 3B",
        startAtUtc: "2026-12-06T09:00:00Z",
        endAtUtc: "2026-12-06T10:00:00Z",
        ownerId: "alice",
      },
    ]);

    render(<TaskBoard />);

    // Archive task from Tasks page
    await user.click(await screen.findByRole("button", { name: "Tasks" }));
    expect(await screen.findByText("Active Q4 checklist")).toBeInTheDocument();
    expect(screen.queryByText("Old October sprint item")).not.toBeInTheDocument();

    await user.click(screen.getByLabelText("Archive Active Q4 checklist"));
    await waitFor(() => {
      expect(screen.queryByText("Active Q4 checklist")).not.toBeInTheDocument();
    });

    // Archive event from Events page
    await user.click(screen.getByRole("button", { name: "Events" }));
    expect(await screen.findByText("Retrospective session")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Archive event Retrospective session"));
    await waitFor(() => {
      expect(screen.queryByText("Retrospective session")).not.toBeInTheDocument();
    });

    // Open 2-Month Archive History view
    await user.click(screen.getByRole("button", { name: "History (2 mo)" }));
    expect(await screen.findByLabelText("Archive history")).toBeInTheDocument();
    expect(await screen.findByText("Active Q4 checklist")).toBeInTheDocument();
    expect(screen.getByText("Old October sprint item")).toBeInTheDocument();
    expect(screen.getByText("Retrospective session")).toBeInTheDocument();

    // Filter to Last 7 Days drops 45-day-old item, keeps newly archived items
    await user.click(screen.getByRole("button", { name: "Last 7 Days" }));
    await waitFor(() => {
      expect(screen.queryByText("Old October sprint item")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Active Q4 checklist")).toBeInTheDocument();

    // Switch back to Last 2 Months and test Type + keyword filters
    await user.click(screen.getByRole("button", { name: "Last 2 Months" }));
    expect(await screen.findByText("Old October sprint item")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Tasks \(/ }));
    expect(screen.queryByText("Retrospective session")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Events \(/ }));
    expect(await screen.findByText("Retrospective session")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^All \(/ }));

    // View archived task inside Drawer and restore both task & event
    await user.click(screen.getByLabelText("View archived task Active Q4 checklist"));
    const drawer = await screen.findByRole("dialog");
    await user.click(within(drawer).getByRole("button", { name: "Restore Task" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    await user.click(screen.getByLabelText("Restore event Retrospective session"));
    await waitFor(() => {
      expect(screen.queryByText("Retrospective session")).not.toBeInTheDocument();
    });

    // Back button returns to Events list where restored event reappears
    await user.click(screen.getByRole("button", { name: "← Back" }));
    expect(await screen.findByText("Retrospective session")).toBeInTheDocument();
  }, 15_000);
});
