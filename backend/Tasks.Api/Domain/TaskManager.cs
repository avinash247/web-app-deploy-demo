using System.Globalization;

namespace Tasks.Api.Domain;

public sealed class TaskManager(ITaskRepository repository, TimeProvider timeProvider)
{
    public const int MaxTitleLength = 120;

    public Task<IReadOnlyList<TaskEntity>> ListAsync(
        bool includeCompleted,
        string userId,
        bool isAdmin,
        string? search = null,
        int? priorityFilter = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(userId))
        {
            throw new ArgumentException("User ID cannot be empty.", nameof(userId));
        }

        var ownerFilter = isAdmin ? null : userId;
        var normalizedSearch = string.IsNullOrWhiteSpace(search) ? null : search.Trim();
        int? normalizedPriority = priorityFilter is > 0 ? priorityFilter : null;

        return repository.ListAsync(includeCompleted, ownerFilter, normalizedSearch, normalizedPriority, cancellationToken);
    }

    public async Task<TaskEntity> CreateAsync(
        string rawTitle,
        string ownerId,
        int priority = 2,
        string? dueAtUtcRaw = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(ownerId))
        {
            throw new ArgumentException("Owner ID cannot be empty.", nameof(ownerId));
        }

        var title = (rawTitle ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(title))
        {
            throw new ArgumentException("Task title cannot be empty.", nameof(rawTitle));
        }

        if (title.Length > MaxTitleLength)
        {
            throw new ArgumentException($"Task title cannot exceed {MaxTitleLength} characters.", nameof(rawTitle));
        }

        var normalizedPriority = priority is >= 1 and <= 3 ? priority : 2;
        DateTimeOffset? parsedDueAt = null;
        if (!string.IsNullOrWhiteSpace(dueAtUtcRaw))
        {
            if (!DateTimeOffset.TryParse(dueAtUtcRaw.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var dt))
            {
                throw new ArgumentException("Due date must be a valid ISO-8601 timestamp.", nameof(dueAtUtcRaw));
            }
            parsedDueAt = dt;
        }

        var entity = new TaskEntity
        {
            Id = Guid.NewGuid().ToString("N"),
            Title = title,
            Completed = false,
            Priority = normalizedPriority,
            DueAtUtc = parsedDueAt,
            OwnerId = ownerId.Trim(),
            CreatedAtUtc = timeProvider.GetUtcNow()
        };

        return await repository.AddAsync(entity, cancellationToken);
    }

    public async Task<TaskEntity> ToggleAsync(
        string id,
        string userId,
        bool isAdmin,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Task ID cannot be empty.", nameof(id));
        }

        var existing = await repository.GetByIdAsync(id, cancellationToken)
            ?? throw new KeyNotFoundException($"Task '{id}' was not found.");

        if (!isAdmin && !string.Equals(existing.OwnerId, userId, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("You do not have permission to modify this task.");
        }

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
