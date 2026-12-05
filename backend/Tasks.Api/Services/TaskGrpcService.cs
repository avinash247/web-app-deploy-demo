using Grpc.Core;
using Tasks.Api.Domain;
using Tasks.Contracts.V1;

namespace Tasks.Api.Services;

public sealed class TaskGrpcService(TaskManager taskManager) : TaskService.TaskServiceBase
{
    public override async Task<ListTasksResponse> ListTasks(ListTasksRequest request, ServerCallContext context)
    {
        var tasks = await taskManager.ListAsync(request.IncludeCompleted, context.CancellationToken);
        var response = new ListTasksResponse();
        response.Tasks.AddRange(tasks.Select(Map));
        return response;
    }

    public override async Task<CreateTaskResponse> CreateTask(CreateTaskRequest request, ServerCallContext context)
    {
        var created = await taskManager.CreateAsync(request.Title, context.CancellationToken);
        return new CreateTaskResponse { Task = Map(created) };
    }

    public override async Task<ToggleTaskResponse> ToggleTask(ToggleTaskRequest request, ServerCallContext context)
    {
        var updated = await taskManager.ToggleAsync(request.Id, context.CancellationToken);
        return new ToggleTaskResponse { Task = Map(updated) };
    }

    public override async Task<DeleteTaskResponse> DeleteTask(DeleteTaskRequest request, ServerCallContext context)
    {
        var deleted = await taskManager.DeleteAsync(request.Id, context.CancellationToken);
        return new DeleteTaskResponse { Deleted = deleted };
    }

    private static TaskItem Map(TaskEntity entity) => new()
    {
        Id = entity.Id,
        Title = entity.Title,
        Completed = entity.Completed,
        CreatedAtUtc = entity.CreatedAtUtc.ToString("O")
    };
}
