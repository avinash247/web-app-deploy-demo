using Microsoft.EntityFrameworkCore;
using Tasks.Api.Domain;

namespace Tasks.Api.Infrastructure;

public sealed class EfTaskRepository(TasksDbContext dbContext) : ITaskRepository
{
    private const int MaxPageSize = 200;

    public async Task<IReadOnlyList<TaskEntity>> ListAsync(
        bool includeCompleted,
        string? ownerIdFilter = null,
        string? search = null,
        int? priorityFilter = null,
        bool includeArchived = false,
        bool archivedOnly = false,
        DateTimeOffset? fromUtc = null,
        DateTimeOffset? toUtc = null,
        CancellationToken cancellationToken = default)
    {
        var query = dbContext.Tasks.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(ownerIdFilter))
        {
            query = query.Where(t => t.OwnerId == ownerIdFilter);
        }

        if (archivedOnly)
        {
            query = query.Where(t => t.ArchivedAtUtc != null);
            if (fromUtc.HasValue)
            {
                query = query.Where(t => t.ArchivedAtUtc >= fromUtc.Value);
            }
            if (toUtc.HasValue)
            {
                query = query.Where(t => t.ArchivedAtUtc <= toUtc.Value);
            }
        }
        else
        {
            if (!includeArchived)
            {
                query = query.Where(t => t.ArchivedAtUtc == null);
            }
            if (fromUtc.HasValue)
            {
                query = query.Where(t => t.CreatedAtUtc >= fromUtc.Value);
            }
            if (toUtc.HasValue)
            {
                query = query.Where(t => t.CreatedAtUtc <= toUtc.Value);
            }
        }

        if (!includeCompleted)
        {
            query = query.Where(t => !t.Completed);
        }

        if (priorityFilter is > 0)
        {
            query = query.Where(t => t.Priority == priorityFilter.Value);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var lowered = search.ToLowerInvariant();
            query = query.Where(t => t.Title.ToLower().Contains(lowered));
        }

        var ordered = archivedOnly
            ? query.OrderByDescending(t => t.ArchivedAtUtc)
            : query.OrderByDescending(t => t.CreatedAtUtc);

        return await ordered
            .Take(MaxPageSize)
            .ToListAsync(cancellationToken);
    }

    public Task<TaskEntity?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
        => dbContext.Tasks.FirstOrDefaultAsync(t => t.Id == id, cancellationToken);

    public async Task<TaskEntity> AddAsync(TaskEntity entity, CancellationToken cancellationToken = default)
    {
        dbContext.Tasks.Add(entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        return entity;
    }

    public async Task<TaskEntity> UpdateAsync(TaskEntity entity, CancellationToken cancellationToken = default)
    {
        dbContext.Tasks.Update(entity);
        await dbContext.SaveChangesAsync(cancellationToken);
        return entity;
    }

    public async Task<bool> DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        var existing = await dbContext.Tasks.FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
        if (existing is null)
        {
            return false;
        }

        dbContext.Tasks.Remove(existing);
        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }
}
