namespace Tasks.Api.Domain;

public sealed class TaskEntity
{
    public string Id { get; init; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public bool Completed { get; set; }
    public int Priority { get; set; } = 2;
    public DateTimeOffset? DueAtUtc { get; set; }
    public string OwnerId { get; init; } = string.Empty;
    public DateTimeOffset CreatedAtUtc { get; init; }
    public DateTimeOffset? ArchivedAtUtc { get; set; }
}
