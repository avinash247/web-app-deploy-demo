using System.Globalization;

namespace Tasks.Api.Domain;

public sealed class TaskManager(ITaskRepository repository, TimeProvider timeProvider)
{
    public const int MaxTitleLength = 120;
    public const int DefaultArchiveHistoryMonths = 2;

    public Task<IReadOnlyList<TaskEntity>> ListAsync(
        bool includeCompleted,
        string userId,
        bool isAdmin,
        string? search = null,
        int? priorityFilter = null,
        bool includeArchived = false,
        bool archivedOnly = false,
        string? fromUtcRaw = null,
        string? toUtcRaw = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(userId))
        {
            throw new ArgumentException("User ID cannot be empty.", nameof(userId));
        }

        var fromUtc = ParseOptionalTimestamp(fromUtcRaw, nameof(fromUtcRaw));
        var toUtc = ParseOptionalTimestamp(toUtcRaw, nameof(toUtcRaw));

        if (fromUtc.HasValue && toUtc.HasValue && toUtc.Value < fromUtc.Value)
        {
            throw new ArgumentException("End filter must be on or after start filter.", nameof(toUtcRaw));
        }

        if (archivedOnly && !fromUtc.HasValue && !toUtc.HasValue)
        {
            var now = timeProvider.GetUtcNow();
            toUtc = now;
            fromUtc = now.AddMonths(-DefaultArchiveHistoryMonths);
        }

        var ownerFilter = isAdmin ? null : userId;
        var normalizedSearch = string.IsNullOrWhiteSpace(search) ? null : search.Trim();
        int? normalizedPriority = priorityFilter is > 0 ? priorityFilter : null;

        return repository.ListAsync(
            includeCompleted,
            ownerFilter,
            normalizedSearch,
            normalizedPriority,
            includeArchived,
            archivedOnly,
            fromUtc,
            toUtc,
            cancellationToken);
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

    public async Task<TaskEntity> SetArchivedAsync(
        string id,
        bool archived,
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

        existing.ArchivedAtUtc = archived ? timeProvider.GetUtcNow() : null;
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

    private static DateTimeOffset? ParseOptionalTimestamp(string? raw, string paramName)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        if (!DateTimeOffset.TryParse(raw.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var parsed))
        {
            throw new ArgumentException("Filter timestamp must be a valid ISO-8601 timestamp.", paramName);
        }

        return parsed;
    }
}
