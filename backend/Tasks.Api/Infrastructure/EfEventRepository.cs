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
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.Events.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(ownerIdFilter))
        {
            query = query.Where(e => e.OwnerId == ownerIdFilter);
        }

        var items = await query.ToListAsync(cancellationToken);
        IEnumerable<EventEntity> filtered = items;

        if (fromUtc.HasValue)
        {
            filtered = filtered.Where(e => e.EndAtUtc >= fromUtc.Value);
        }

        if (toUtc.HasValue)
        {
            filtered = filtered.Where(e => e.StartAtUtc <= toUtc.Value);
        }

        return filtered
            .OrderBy(e => e.StartAtUtc)
            .Take(MaxPageSize)
            .ToList();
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
