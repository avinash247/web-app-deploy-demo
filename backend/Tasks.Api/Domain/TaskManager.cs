namespace Tasks.Api.Domain;

public sealed class TaskManager(ITaskRepository repository, TimeProvider timeProvider)
{
    public const int MaxTitleLength = 120;

    public Task<IReadOnlyList<TaskEntity>> ListAsync(bool includeCompleted, CancellationToken cancellationToken = default)
        => repository.ListAsync(includeCompleted, cancellationToken);

    public async Task<TaskEntity> CreateAsync(string rawTitle, CancellationToken cancellationToken = default)
    {
        var title = (rawTitle ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(title))
        {
            throw new ArgumentException("Task title cannot be empty.", nameof(rawTitle));
        }

        if (title.Length > MaxTitleLength)
        {
            throw new ArgumentException($"Task title cannot exceed {MaxTitleLength} characters.", nameof(rawTitle));
        }

        var entity = new TaskEntity
        {
            Id = Guid.NewGuid().ToString("N"),
            Title = title,
            Completed = false,
            CreatedAtUtc = timeProvider.GetUtcNow()
        };

        return await repository.AddAsync(entity, cancellationToken);
    }

    public async Task<TaskEntity> ToggleAsync(string id, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Task ID cannot be empty.", nameof(id));
        }

        var existing = await repository.GetByIdAsync(id, cancellationToken)
            ?? throw new KeyNotFoundException($"Task '{id}' was not found.");

        existing.Completed = !existing.Completed;
        return await repository.UpdateAsync(existing, cancellationToken);
    }

    public async Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Task ID cannot be empty.", nameof(id));
        }

        return await repository.DeleteAsync(id, cancellationToken);
    }
}
