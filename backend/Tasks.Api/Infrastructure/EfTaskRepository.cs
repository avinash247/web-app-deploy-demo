using Microsoft.EntityFrameworkCore;
using Tasks.Api.Domain;

namespace Tasks.Api.Infrastructure;

public sealed class EfTaskRepository(TasksDbContext dbContext) : ITaskRepository
{
    public async Task<IReadOnlyList<TaskEntity>> ListAsync(bool includeCompleted, CancellationToken cancellationToken = default)
    {
        var query = dbContext.Tasks.AsNoTracking();
        if (!includeCompleted)
        {
            query = query.Where(t => !t.Completed);
        }

        var items = await query.ToListAsync(cancellationToken);
        return items.OrderByDescending(t => t.CreatedAtUtc).ToList();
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
