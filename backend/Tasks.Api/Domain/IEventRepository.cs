namespace Tasks.Api.Domain;

public interface IEventRepository
{
    Task<IReadOnlyList<EventEntity>> ListAsync(
        DateTimeOffset? fromUtc = null,
        DateTimeOffset? toUtc = null,
        string? ownerIdFilter = null,
        bool includeArchived = false,
        bool archivedOnly = false,
        CancellationToken cancellationToken = default);
    Task<EventEntity?> GetByIdAsync(string id, CancellationToken cancellationToken = default);
    Task<EventEntity> AddAsync(EventEntity entity, CancellationToken cancellationToken = default);
    Task<EventEntity> UpdateAsync(EventEntity entity, CancellationToken cancellationToken = default);
    Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default);
}
