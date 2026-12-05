namespace Tasks.Api.Domain;

public interface ITaskRepository
{
    Task<IReadOnlyList<TaskEntity>> ListAsync(
        bool includeCompleted,
        string? ownerIdFilter = null,
        string? search = null,
        int? priorityFilter = null,
        CancellationToken cancellationToken = default);
    Task<TaskEntity?> GetByIdAsync(string id, CancellationToken cancellationToken = default);
    Task<TaskEntity> AddAsync(TaskEntity entity, CancellationToken cancellationToken = default);
    Task<TaskEntity> UpdateAsync(TaskEntity entity, CancellationToken cancellationToken = default);
    Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default);
}
