using Microsoft.EntityFrameworkCore;
using Tasks.Api.Domain;

namespace Tasks.Api.Infrastructure;

public sealed class EfEventRepository(TasksDbContext dbContext) : IEventRepository
{
    private const int MaxPageSize = 200;

    public async Task<IReadOnlyList<EventEntity>> ListAsync(
        DateTimeOffset? fromUtc = null,
        DateTimeOffset? toUtc = null,
        string? ownerIdFilter = null,
        bool includeArchived = false,
        bool archivedOnly = false,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.Events.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(ownerIdFilter))
        {
            query = query.Where(e => e.OwnerId == ownerIdFilter);
        }

        if (archivedOnly)
        {
            query = query.Where(e => e.ArchivedAtUtc != null);
            if (fromUtc.HasValue)
            {
                query = query.Where(e => e.ArchivedAtUtc >= fromUtc.Value);
            }
            if (toUtc.HasValue)
            {
                query = query.Where(e => e.ArchivedAtUtc <= toUtc.Value);
            }
        }
        else
        {
            if (!includeArchived)
            {
                query = query.Where(e => e.ArchivedAtUtc == null);
            }
            if (fromUtc.HasValue)
            {
                query = query.Where(e => e.EndAtUtc >= fromUtc.Value);
            }
            if (toUtc.HasValue)
            {
                query = query.Where(e => e.StartAtUtc <= toUtc.Value);
            }
        }

        var ordered = archivedOnly
            ? query.OrderByDescending(e => e.ArchivedAtUtc)
            : query.OrderBy(e => e.StartAtUtc);

        return await ordered
            .Take(MaxPageSize)
            .ToListAsync(cancellationToken);
    }

    public Task<EventEntity?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
        => dbContext.Events.FirstOrDefaultAsync(e => e.Id == id, cancellationToken);

    public async Task<EventEntity> AddAsync(EventEntity entity, CancellationToken cancellationToken = default)
    {
        dbContext.Events.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        return entity;
    }

    public async Task<EventEntity> UpdateAsync(EventEntity entity, CancellationToken cancellationToken = default)
    {
        dbContext.Events.Update(entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        return entity;
    }

    public async Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        var existing = await dbContext.Events.FirstOrDefaultAsync(e => e.Id == id, cancellationToken);
        if (existing is null)
        {
            return false;
        }

        dbContext.Events.Remove(existing);
        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }
}
