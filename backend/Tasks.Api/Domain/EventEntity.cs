namespace Tasks.Api.Domain;

public sealed class EventEntity
{
    public string Id { get; init; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public DateTimeOffset StartAtUtc { get; set; }
    public DateTimeOffset EndAtUtc { get; set; }
    public string Location { get; set; } = string.Empty;
    public string OwnerId { get; init; } = string.Empty;
    public DateTimeOffset CreatedAtUtc { get; init; }
    public DateTimeOffset? ArchivedAtUtc { get; set; }
}
