using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Tasks.Api.Domain;

namespace Tasks.Api.Infrastructure;

public sealed class TasksDbContext(DbContextOptions<TasksDbContext> options) : DbContext(options)
{
    public DbSet<TaskEntity> Tasks => Set<TaskEntity>();
    public DbSet<EventEntity> Events => Set<EventEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TaskEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Id).HasMaxLength(64);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(TaskManager.MaxTitleLength);
            entity.Property(e => e.Completed).IsRequired();
            entity.Property(e => e.Priority).IsRequired();
            entity.Property(e => e.OwnerId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.CreatedAtUtc).IsRequired();
            entity.HasIndex(e => e.OwnerId);
            entity.HasIndex(e => e.CreatedAtUtc);
            entity.HasIndex(e => e.ArchivedAtUtc);
        });

        modelBuilder.Entity<EventEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Id).HasMaxLength(64);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(EventManager.MaxTitleLength);
            entity.Property(e => e.Description).IsRequired().HasMaxLength(EventManager.MaxDescriptionLength);
            entity.Property(e => e.Location).IsRequired().HasMaxLength(EventManager.MaxLocationLength);
            entity.Property(e => e.StartAtUtc).IsRequired();
            entity.Property(e => e.EndAtUtc).IsRequired();
            entity.Property(e => e.OwnerId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.CreatedAtUtc).IsRequired();
            entity.HasIndex(e => e.OwnerId);
            entity.HasIndex(e => e.StartAtUtc);
            entity.HasIndex(e => e.ArchivedAtUtc);
        });

        // SQLite cannot translate DateTimeOffset comparisons/ordering natively; store as sortable binary/ticks in SQLite
        // while keeping native datetimeoffset/timestamptz columns in MSSQL and PostgreSQL.
        if (Database.IsSqlite())
        {
            var converter = new DateTimeOffsetToBinaryConverter();
            foreach (var entityType in modelBuilder.Model.GetEntityTypes())
            {
                foreach (var property in entityType.GetProperties())
                {
                    if (property.ClrType == typeof(DateTimeOffset) || property.ClrType == typeof(DateTimeOffset?))
                    {
                        property.SetValueConverter(converter);
                    }
                }
            }
        }
    }
}
