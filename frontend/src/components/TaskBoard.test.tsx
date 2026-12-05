import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { TaskBoard } from "./TaskBoard";
import { resetMockTasks } from "@/mocks/handlers";
import { server } from "@/mocks/server";

describe("TaskBoard (Vitest + RTL + MSW gRPC-Web)", () => {
  it("loads tasks from the mocked gRPC-Web endpoint", async () => {
    resetMockTasks([
      { id: "1", title: "Configure Buf breaking checks", completed: false },
      { id: "2", title: "Run .NET WebApplicationFactory tests", completed: true },
    ]);

    render(<TaskBoard />);

    expect(await screen.findByText("Configure Buf breaking checks")).toBeInTheDocument();
    expect(screen.getByText("Run .NET WebApplicationFactory tests")).toBeInTheDocument();
    expect(screen.getByText("2 tasks")).toBeInTheDocument();
  });

  it("creates, toggles, filters, and deletes a task via gRPC-Web network calls", async () => {
    const user = userEvent.setup();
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

    // Hide completed tasks -> ListTasks(includeCompleted: false)
    await user.click(screen.getByLabelText("Show completed tasks"));
    await waitFor(() => {
      expect(screen.queryByText("Verify Playwright E2E")).not.toBeInTheDocument();
    });

    // Show completed tasks again -> delete it
    await user.click(screen.getByLabelText("Show completed tasks"));
    expect(await screen.findByText("Verify Playwright E2E")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Delete Verify Playwright E2E"));
    expect(await screen.findByText("No tasks yet. Add one above!")).toBeInTheDocument();
  });

  it("validates empty input before sending a request", async () => {
    const user = userEvent.setup();
    resetMockTasks([]);

    render(<TaskBoard />);
    await screen.findByText("No tasks yet. Add one above!");

    await user.click(screen.getByRole("button", { name: "Add Task" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please enter a task title.");
  });

  it("surfaces server-returned gRPC InvalidArgument errors", async () => {
    const user = userEvent.setup();
    resetMockTasks([]);

    render(<TaskBoard />);
    await screen.findByText("No tasks yet. Add one above!");

    await user.type(screen.getByLabelText("New task title"), "x".repeat(121));
    await user.click(screen.getByRole("button", { name: "Add Task" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Task title cannot exceed 120 characters.");
  });

  it("handles gRPC NotFound when toggling a deleted task", async () => {
    const user = userEvent.setup();
    resetMockTasks([{ id: "stale-1", title: "Stale item", completed: false }]);

    render(<TaskBoard />);
    const toggle = await screen.findByLabelText("Toggle Stale item");

    // Simulate backend deletion before user clicks toggle
    resetMockTasks([]);
    await user.click(toggle);

    expect(await screen.findByRole("alert")).toHaveTextContent("Task 'stale-1' was not found.");
  });

  it("renders an alert when initial ListTasks fails at network level", async () => {
    server.use(
      http.post("*/tasks.v1.TaskService/ListTasks", () => {
        return HttpResponse.error();
      })
    );

    render(<TaskBoard />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("renders an alert when DeleteTask or refreshTasks fails", async () => {
    const user = userEvent.setup();
    resetMockTasks([{ id: "del-1", title: "Delete failure item", completed: false }]);

    render(<TaskBoard />);
    const deleteBtn = await screen.findByLabelText("Delete Delete failure item");

    server.use(
      http.post("*/tasks.v1.TaskService/DeleteTask", () => {
        return HttpResponse.error();
      })
    );

    await user.click(deleteBtn);
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    // Also cover refreshTasks failure branch after CreateTask succeeds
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
});
