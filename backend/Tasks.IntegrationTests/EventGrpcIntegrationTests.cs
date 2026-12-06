using System.Net;
using System.Net.Http.Json;
using Grpc.Core;
using Grpc.Net.Client;
using Microsoft.AspNetCore.Mvc.Testing;
using Shouldly;
using Tasks.Api.Auth;
using Tasks.Contracts.Schedule.V1;

namespace Tasks.IntegrationTests;

public sealed class EventGrpcIntegrationTests : IClassFixture<TasksApiWebAppFactory>
{
    private readonly TasksApiWebAppFactory _factory;

    public EventGrpcIntegrationTests(TasksApiWebAppFactory factory)
    {
        _factory = factory;
    }

    private async Task<EventService.EventServiceClient> CreateAuthenticatedEventClientAsync(
        string username,
        string password)
    {
        var httpClient = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = true
        });
        var loginResp = await httpClient.PostAsJsonAsync("/auth/login", new LoginRequest(username, password));
        loginResp.StatusCode.ShouldBe(HttpStatusCode.OK);

        var channel = GrpcChannel.ForAddress(httpClient.BaseAddress!, new GrpcChannelOptions
        {
            HttpClient = httpClient
        });
        return new EventService.EventServiceClient(channel);
    }

    [Fact]
    public async Task EventLifecycle_CreateListUpdateDelete_WorksEndToEnd()
    {
        var adminClient = await CreateAuthenticatedEventClientAsync("admin", "AdminPass123!");

        var created = await adminClient.CreateEventAsync(new CreateEventRequest
        {
            Title = "Architecture Review",
            Description = "Review gRPC + Next.js scale plan",
            StartAtUtc = "2026-12-10T14:00:00Z",
            EndAtUtc = "2026-12-10T15:00:00Z",
            Location = "Conference Room B"
        });

        created.Event.Id.ShouldNotBeNullOrWhiteSpace();
        created.Event.Title.ShouldBe("Architecture Review");
        created.Event.OwnerId.ShouldBe("admin");

        var list = await adminClient.ListEventsAsync(new ListEventsRequest
        {
            FromUtc = "2026-12-10T00:00:00Z",
            ToUtc = "2026-12-11T00:00:00Z"
        });
        list.Events.ShouldContain(e => e.Id == created.Event.Id);

        var updated = await adminClient.UpdateEventAsync(new UpdateEventRequest
        {
            Id = created.Event.Id,
            Title = "Architecture Review (Updated)",
            Description = "Extended session",
            StartAtUtc = "2026-12-10T14:00:00Z",
            EndAtUtc = "2026-12-10T15:30:00Z",
            Location = "Teams"
        });
        updated.Event.Title.ShouldBe("Architecture Review (Updated)");
        updated.Event.Location.ShouldBe("Teams");

        var deleted = await adminClient.DeleteEventAsync(new DeleteEventRequest { Id = created.Event.Id });
        deleted.Deleted.ShouldBeTrue();
    }

    [Fact]
    public async Task MemberAuthorizationAndValidation_EnforcedOnEventService()
    {
        var adminClient = await CreateAuthenticatedEventClientAsync("admin", "AdminPass123!");
        var adminEvent = await adminClient.CreateEventAsync(new CreateEventRequest
        {
            Title = "Admin Roadmap",
            StartAtUtc = "2026-12-12T10:00:00Z",
            EndAtUtc = "2026-12-12T11:00:00Z"
        });

        var aliceClient = await CreateAuthenticatedEventClientAsync("alice", "AlicePass123!");
        var aliceEvent = await aliceClient.CreateEventAsync(new CreateEventRequest
        {
            Title = "Alice Sync",
            StartAtUtc = "2026-12-12T12:00:00Z",
            EndAtUtc = "2026-12-12T13:00:00Z"
        });

        var aliceList = await aliceClient.ListEventsAsync(new ListEventsRequest());
        aliceList.Events.ShouldContain(e => e.Id == aliceEvent.Event.Id);
        aliceList.Events.ShouldNotContain(e => e.Id == adminEvent.Event.Id);

        var badRangeEx = await Should.ThrowAsync<RpcException>(async () =>
            await aliceClient.CreateEventAsync(new CreateEventRequest
            {
                Title = "Broken time",
                StartAtUtc = "2026-12-12T15:00:00Z",
                EndAtUtc = "2026-12-12T14:00:00Z"
            }));
        badRangeEx.StatusCode.ShouldBe(StatusCode.InvalidArgument);

        var crossUpdateEx = await Should.ThrowAsync<RpcException>(async () =>
            await aliceClient.UpdateEventAsync(new UpdateEventRequest
            {
                Id = adminEvent.Event.Id,
                Title = "Unauthorized edit",
                StartAtUtc = "2026-12-12T10:00:00Z",
                EndAtUtc = "2026-12-12T11:00:00Z"
            }));
        crossUpdateEx.StatusCode.ShouldBe(StatusCode.PermissionDenied);

        var memberDeleteEx = await Should.ThrowAsync<RpcException>(async () =>
            await aliceClient.DeleteEventAsync(new DeleteEventRequest { Id = aliceEvent.Event.Id }));
        memberDeleteEx.StatusCode.ShouldBe(StatusCode.PermissionDenied);

        await adminClient.DeleteEventAsync(new DeleteEventRequest { Id = aliceEvent.Event.Id });
        await adminClient.DeleteEventAsync(new DeleteEventRequest { Id = adminEvent.Event.Id });
    }

    [Fact]
    public async Task ArchiveAndRestoreEvent_WorksAcrossActiveAndTwoMonthHistoryViews()
    {
        var aliceClient = await CreateAuthenticatedEventClientAsync("alice", "AlicePass123!");
        var adminClient = await CreateAuthenticatedEventClientAsync("admin", "AdminPass123!");

        var created = await aliceClient.CreateEventAsync(new CreateEventRequest
        {
            Title = "Sprint Retrospective Archive",
            StartAtUtc = DateTimeOffset.UtcNow.AddDays(-10).ToString("O"),
            EndAtUtc = DateTimeOffset.UtcNow.AddDays(-10).AddHours(1).ToString("O"),
            Location = "Main Room"
        });

        var archived = await aliceClient.ArchiveEventAsync(new ArchiveEventRequest
        {
            Id = created.Event.Id,
            Archived = true
        });
        archived.Event.ArchivedAtUtc.ShouldNotBeNullOrWhiteSpace();

        var activeList = await aliceClient.ListEventsAsync(new ListEventsRequest());
        activeList.Events.ShouldNotContain(e => e.Id == created.Event.Id);

        var historyList = await aliceClient.ListEventsAsync(new ListEventsRequest { ArchivedOnly = true });
        historyList.Events.ShouldContain(e => e.Id == created.Event.Id);

        var restored = await aliceClient.ArchiveEventAsync(new ArchiveEventRequest
        {
            Id = created.Event.Id,
            Archived = false
        });
        restored.Event.ArchivedAtUtc.ShouldBeEmpty();

        var activeRestoredList = await aliceClient.ListEventsAsync(new ListEventsRequest());
        activeRestoredList.Events.ShouldContain(e => e.Id == created.Event.Id);

        await adminClient.DeleteEventAsync(new DeleteEventRequest { Id = created.Event.Id });
    }
}
