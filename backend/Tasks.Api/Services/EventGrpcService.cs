using Grpc.Core;
using Microsoft.AspNetCore.Authorization;
using Tasks.Api.Auth;
using Tasks.Api.Domain;
using Tasks.Api.Observability;
using Tasks.Contracts.Schedule.V1;

namespace Tasks.Api.Services;

[Authorize]
public sealed class EventGrpcService(EventManager eventManager, ICurrentUserProvider currentUser) : EventService.EventServiceBase
{
    public override async Task<ListEventsResponse> ListEvents(ListEventsRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var events = await eventManager.ListAsync(
            request.FromUtc,
            request.ToUtc,
            userId,
            currentUser.IsAdmin,
            request.IncludeArchived,
            request.ArchivedOnly,
            context.CancellationToken);

        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "list_events"),
            new KeyValuePair<string, object?>("outcome", "success"));

        var response = new ListEventsResponse();
        response.Events.AddRange(events.Select(Map));
        return response;
    }

    public override async Task<CreateEventResponse> CreateEvent(CreateEventRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var created = await eventManager.CreateAsync(
            request.Title,
            request.Description,
            request.StartAtUtc,
            request.EndAtUtc,
            request.Location,
            userId,
            context.CancellationToken);

        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "create_event"),
            new KeyValuePair<string, object?>("outcome", "success"));

        return new CreateEventResponse { Event = Map(created) };
    }

    public override async Task<UpdateEventResponse> UpdateEvent(UpdateEventRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var updated = await eventManager.UpdateAsync(
            request.Id,
            request.Title,
            request.Description,
            request.StartAtUtc,
            request.EndAtUtc,
            request.Location,
            userId,
            currentUser.IsAdmin,
            context.CancellationToken);

        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "update_event"),
            new KeyValuePair<string, object?>("outcome", "success"));

        return new UpdateEventResponse { Event = Map(updated) };
    }

    [Authorize(Roles = "Admin")]
    public override async Task<DeleteEventResponse> DeleteEvent(DeleteEventRequest request, ServerCallContext context)
    {
        var deleted = await eventManager.DeleteAsync(request.Id, context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "delete_event"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new DeleteEventResponse { Deleted = deleted };
    }

    public override async Task<ArchiveEventResponse> ArchiveEvent(ArchiveEventRequest request, ServerCallContext context)
    {
        var userId = RequireUserId();
        var updated = await eventManager.SetArchivedAsync(
            request.Id,
            request.Archived,
            userId,
            currentUser.IsAdmin,
            context.CancellationToken);
        TasksTelemetry.OperationsCounter.Add(1,
            new KeyValuePair<string, object?>("operation", "archive_event"),
            new KeyValuePair<string, object?>("outcome", "success"));
        return new ArchiveEventResponse { Event = Map(updated) };
    }

    private string RequireUserId()
    {
        if (!currentUser.IsAuthenticated || string.IsNullOrWhiteSpace(currentUser.Username))
        {
            throw new RpcException(new Status(StatusCode.Unauthenticated, "Authentication required."));
        }

        return currentUser.Username;
    }

    private static EventItem Map(EventEntity entity) => new()
    {
        Id = entity.Id,
        Title = entity.Title,
        Description = entity.Description,
        StartAtUtc = entity.StartAtUtc.ToString("O"),
        EndAtUtc = entity.EndAtUtc.ToString("O"),
        Location = entity.Location,
        OwnerId = entity.OwnerId,
        CreatedAtUtc = entity.CreatedAtUtc.ToString("O"),
        ArchivedAtUtc = entity.ArchivedAtUtc?.ToString("O") ?? string.Empty
    };
}
