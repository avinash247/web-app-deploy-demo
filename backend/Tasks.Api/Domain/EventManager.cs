using System.Globalization;

namespace Tasks.Api.Domain;

public sealed class EventManager(IEventRepository repository, TimeProvider timeProvider)
{
    public const int MaxTitleLength = 120;
    public const int MaxDescriptionLength = 500;
    public const int MaxLocationLength = 120;
    public const int DefaultArchiveHistoryMonths = 2;

    public Task<IReadOnlyList<EventEntity>> ListAsync(
        string? fromUtcRaw,
        string? toUtcRaw,
        string userId,
        bool isAdmin,
        bool includeArchived = false,
        bool archivedOnly = false,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(userId))
        {
            throw new ArgumentException("User ID cannot be empty.", nameof(userId));
        }

        DateTimeOffset? fromUtc = ParseOptionalTimestamp(fromUtcRaw, nameof(fromUtcRaw));
        DateTimeOffset? toUtc = ParseOptionalTimestamp(toUtcRaw, nameof(toUtcRaw));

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
        return repository.ListAsync(fromUtc, toUtc, ownerFilter, includeArchived, archivedOnly, cancellationToken);
    }

    public async Task<EventEntity> CreateAsync(
        string rawTitle,
        string? rawDescription,
        string startAtUtcRaw,
        string endAtUtcRaw,
        string? rawLocation,
        string ownerId,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(ownerId))
        {
            throw new ArgumentException("Owner ID cannot be empty.", nameof(ownerId));
        }

        var (title, description, location, startAtUtc, endAtUtc) = ValidateFields(
            rawTitle, rawDescription, startAtUtcRaw, endAtUtcRaw, rawLocation);

        var entity = new EventEntity
        {
            Id = Guid.NewGuid().ToString("N"),
            Title = title,
            Description = description,
            Location = location,
            StartAtUtc = startAtUtc,
            EndAtUtc = endAtUtc,
            OwnerId = ownerId.Trim(),
            CreatedAtUtc = timeProvider.GetUtcNow()
        };

        return await repository.AddAsync(entity, cancellationToken);
    }

    public async Task<EventEntity> UpdateAsync(
        string id,
        string rawTitle,
        string? rawDescription,
        string startAtUtcRaw,
        string endAtUtcRaw,
        string? rawLocation,
        string userId,
        bool isAdmin,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Event ID cannot be empty.", nameof(id));
        }

        var existing = await repository.GetByIdAsync(id, cancellationToken)
            ?? throw new KeyNotFoundException($"Event '{id}' was not found.");

        if (!isAdmin && !string.Equals(existing.OwnerId, userId, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("You do not have permission to modify this event.");
        }

        var (title, description, location, startAtUtc, endAtUtc) = ValidateFields(
            rawTitle, rawDescription, startAtUtcRaw, endAtUtcRaw, rawLocation);

        existing.Title = title;
        existing.Description = description;
        existing.Location = location;
        existing.StartAtUtc = startAtUtc;
        existing.EndAtUtc = endAtUtc;

        return await repository.UpdateAsync(existing, cancellationToken);
    }

    public async Task<EventEntity> SetArchivedAsync(
        string id,
        bool archived,
        string userId,
        bool isAdmin,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Event ID cannot be empty.", nameof(id));
        }

        var existing = await repository.GetByIdAsync(id, cancellationToken)
            ?? throw new KeyNotFoundException($"Event '{id}' was not found.");

        if (!isAdmin && !string.Equals(existing.OwnerId, userId, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("You do not have permission to modify this event.");
        }

        existing.ArchivedAtUtc = archived ? timeProvider.GetUtcNow() : null;
        return await repository.UpdateAsync(existing, cancellationToken);
    }

    public async Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            throw new ArgumentException("Event ID cannot be empty.", nameof(id));
        }

        return await repository.DeleteAsync(id, cancellationToken);
    }

    private static (string Title, string Description, string Location, DateTimeOffset Start, DateTimeOffset End) ValidateFields(
        string rawTitle,
        string? rawDescription,
        string startAtUtcRaw,
        string endAtUtcRaw,
        string? rawLocation)
    {
        var title = (rawTitle ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(title))
        {
            throw new ArgumentException("Event title cannot be empty.", nameof(rawTitle));
        }
        if (title.Length > MaxTitleLength)
        {
            throw new ArgumentException($"Event title cannot exceed {MaxTitleLength} characters.", nameof(rawTitle));
        }

        var description = (rawDescription ?? string.Empty).Trim();
        if (description.Length > MaxDescriptionLength)
        {
            throw new ArgumentException($"Event description cannot exceed {MaxDescriptionLength} characters.", nameof(rawDescription));
        }

        var location = (rawLocation ?? string.Empty).Trim();
        if (location.Length > MaxLocationLength)
        {
            throw new ArgumentException($"Event location cannot exceed {MaxLocationLength} characters.", nameof(rawLocation));
        }

        var startAt = ParseRequiredTimestamp(startAtUtcRaw, nameof(startAtUtcRaw), "Event start time");
        var endAt = ParseRequiredTimestamp(endAtUtcRaw, nameof(endAtUtcRaw), "Event end time");

        if (endAt <= startAt)
        {
            throw new ArgumentException("Event end time must be after start time.", nameof(endAtUtcRaw));
        }

        return (title, description, location, startAt, endAt);
    }

    private static DateTimeOffset ParseRequiredTimestamp(string raw, string paramName, string label)
    {
        if (string.IsNullOrWhiteSpace(raw) ||
            !DateTimeOffset.TryParse(raw.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var parsed))
        {
            throw new ArgumentException($"{label} must be a valid ISO-8601 timestamp.", paramName);
        }

        return parsed;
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
