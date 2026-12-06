using Grpc.Core;
using Microsoft.AspNetCore.Authorization;
using Tasks.Api.Auth;
using Tasks.Api.Domain;
using Tasks.Api.Observability;
using Tasks.Contracts.V1;

namespace Tasks.Api.Services;

[Authorize]
public sealed class TaskGrpcService(TaskManager taskManager, ICurrentUserProvider currentUser) : TaskService.TaskServiceBase
{
    public override async Task<ListTasksResponse> ListTasks(ListTasksRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var tasks = await taskManager.ListAsync(
            request.IncludeCompleted,
            userId,
            currentUser.IsAdmin,
            request.Search,
            (int)request.PriorityFilter,
            request.IncludeArchived,
            request.ArchivedOnly,
            request.FromUtc,
            request.ToUtc,
            context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "list_tasks"),
            new KeyValuePair<string, object?>("outcome", "success"));
        var response = new ListTasksResponse();
        response.Tasks.AddRange(tasks.Select(Map));
        return response;
    }

    public override async Task<CreateTaskResponse> CreateTask(CreateTaskRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var created = await taskManager.CreateAsync(
            request.Title,
            userId,
            (int)request.Priority,
            request.DueAtUtc,
            context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "create_task"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new CreateTaskResponse { Task = Map(created) };
    }

    public override async Task<ToggleTaskResponse> ToggleTask(ToggleTaskRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var updated = await taskManager.ToggleAsync(request.Id, userId, currentUser.IsAdmin, context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "toggle_task"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new ToggleTaskResponse { Task = Map(updated) };
    }

    [Authorize(Roles = "Admin")]
    public override async Task<DeleteTaskResponse> DeleteTask(DeleteTaskRequest request, ServerCallContext context)
    {
        var deleted = await taskManager.DeleteAsync(request.Id, context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "delete_task"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new DeleteTaskResponse { Deleted = deleted };
    }

    public override async Task<ArchiveTaskResponse> ArchiveTask(ArchiveTaskRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var updated = await taskManager.SetArchivedAsync(
            request.Id,
            request.Archived,
            userId,
            currentUser.IsAdmin,
            context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "archive_task"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new ArchiveTaskResponse { Task = Map(updated) };
    }

    private string RequireUserId()
    {
        if (!currentUser.IsAuthenticated || string.IsNullOrWhiteSpace(currentUser.Username))
        {
            throw new RpcException(new Status(StatusCode.Unauthenticated, "Authentication required."));
        }

        return currentUser.Username;
    }

    private static TaskItem Map(TaskEntity entity) => new()
    {
        Id = entity.Id,
        Title = entity.Title,
        Completed = entity.Completed,
        CreatedAtUtc = entity.CreatedAtUtc.ToString("O"),
        Priority = Enum.IsDefined(typeof(TaskPriority), entity.Priority)
            ? (TaskPriority)entity.Priority
            : TaskPriority.Medium,
        DueAtUtc = entity.DueAtUtc?.ToString("O") ?? string.Empty,
        ArchivedAtUtc = entity.ArchivedAtUtc?.ToString("O") ?? string.Empty
    };
}
