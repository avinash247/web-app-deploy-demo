import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { TaskBoard } from "./TaskBoard";
import { resetMockSession, resetMockTasks } from "@/mocks/handlers";
import { server } from "@/mocks/server";

describe("TaskBoard (Vitest + RTL + MSW Auth & gRPC-Web)", () => {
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

  it("loads tasks for an authenticated Admin session", async () => {
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([
      { id: "1", title: "Configure Buf breaking checks", completed: false, ownerId: "alice" },
      { id: "2", title: "Run .NET WebApplicationFactory tests", completed: true, ownerId: "admin" },
    ]);

    render(<TaskBoard />);

    expect(await screen.findByText("Configure Buf breaking checks")).toBeInTheDocument();
    expect(screen.getByText("Run .NET WebApplicationFactory tests")).toBeInTheDocument();
    expect(screen.getByText("2 tasks")).toBeInTheDocument();
  });

  it("creates, toggles, filters, and deletes a task as Admin via gRPC-Web", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([]);

    render(<TaskBoard />);
    expect(await screen.findByText("No tasks yet. Add one above!")).toBeInTheDocument();

    const input = screen.getByLabelText("New task title");
    await user.type(input, "Verify Playwright E2E");
    await user.click(screen.getByRole("button", { name: "Add Task" }));

    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();

    const toggleCheckbox = screen.getByLabelText("Toggle Verify Playwright E2E");
    await user.click(toggleCheckbox);
    await waitFor(() => expect(toggleCheckbox).toBeChecked());

    await user.click(screen.getByLabelText("Show completed tasks"));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });

    await user.click(screen.getByLabelText("Show completed tasks"));
    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete Verify Playwright E2E"));
    expect(await screen.findByText("No tasks yet. Add one above!")).toBeInTheDocument();
  });

  it("validates empty task input and surfaces server gRPC errors", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([{ id: "stale-1", title: "Stale item", completed: false, ownerId: "admin" }]);

    render(<TaskBoard />);
    const toggle = await screen.findByLabelText("Toggle Stale item");

    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a task title.");

    await user.type(screen.getByLabelText("New task title"), "x".repeat(121));
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Task title cannot exceed 120 characters.");

    resetMockTasks([]);
    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent("Task 'stale-1' was not found.");
  });

  it("renders alerts when ListTasks, DeleteTask, or refreshTasks fail", async () => {
    const user = userEvent.setup();
    resetMockSession({ username: "admin", role: "Admin" });
    resetMockTasks([{ id: "del-1", title: "Delete failure item", completed: false, ownerId: "admin" }]);

    render(<TaskBoard />);
    const deleteBtn = await screen.findByLabelText("Delete Delete failure item");

    server.use(
      http.post("*/tasks.v1.TaskService/DeleteTask", () => {
        return HttpResponse.error();
      })
    );

    await user.click(deleteBtn);
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    server.resetHandlers();
    server.use(
      http.post("*/tasks.v1.TaskService/ListTasks", () => {
        return HttpResponse.error();
      })
    );

    await user.type(screen.getByLabelText("New task title"), "Triggers refresh failure");
    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("surfaces session check, login server, and sign-out failures", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/auth/session", () => {
        return new HttpResponse(null, { status: 500 });
      })
    );

    render(<TaskBoard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Session check failed (500)");

    server.use(
      http.post("*/auth/login", () => {
        return new HttpResponse(null, { status: 503 });
      })
    );
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "AlicePass123!");
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in failed (503)");

    server.resetHandlers();
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    await screen.findByRole("button", { name: "Sign Out" });

    server.use(
      http.post("*/auth/logout", () => {
        return new HttpResponse(null, { status: 500 });
      })
    );
    await user.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign out failed (500)");
  });
});
