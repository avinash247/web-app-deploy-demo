using NSubstitute;
using Shouldly;
using Tasks.Api.Domain;

namespace Tasks.UnitTests;

public sealed class EventManagerTests
{
    private readonly IEventRepository _repository = Substitute.For<IEventRepository>();
    private readonly FakeTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 5, 10, 0, 0, TimeSpan.Zero));
    private readonly EventManager _sut;

    public EventManagerTests()
    {
        _sut = new EventManager(_repository, _timeProvider);
        _repository.AddAsync(Arg.Any<EventEntity>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<EventEntity>());
        _repository.UpdateAsync(Arg.Any<EventEntity>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<EventEntity>());
    }

    [Fact]
    public async Task CreateAsync_ValidEvent_TrimsAndPersists()
    {
        var created = await _sut.CreateAsync(
            "  Sprint Planning  ",
            "  Q1 Roadmap review  ",
            "2026-12-06T09:00:00Z",
            "2026-12-06T10:00:00Z",
            "  Room 4A  ",
            "alice");

        created.Title.ShouldBe("Sprint Planning");
        created.Description.ShouldBe("Q1 Roadmap review");
        created.Location.ShouldBe("Room 4A");
        created.OwnerId.ShouldBe("alice");
        created.EndAtUtc.ShouldBeGreaterThan(created.StartAtUtc);
    }

    [Fact]
    public async Task CreateAsync_EndBeforeOrEqualStart_ThrowsArgumentException()
    {
        var ex = await Should.ThrowAsync<ArgumentException>(() =>
            _sut.CreateAsync(
                "Invalid Meeting",
                "",
                "2026-12-06T10:00:00Z",
                "2026-12-06T09:00:00Z",
                "",
                "alice"));

        ex.Message.ShouldContain("after start time");
    }

    [Fact]
    public async Task UpdateAsync_DifferentMember_ThrowsUnauthorizedAccessException()
    {
        var existing = new EventEntity
        {
            Id = "evt-1",
            Title = "Admin Event",
            OwnerId = "admin",
            StartAtUtc = DateTimeOffset.Parse("2026-12-06T09:00:00Z"),
            EndAtUtc = DateTimeOffset.Parse("2026-12-06T10:00:00Z")
        };
        _repository.GetByIdAsync("evt-1", Arg.Any<CancellationToken>()).Returns(existing);

        await Should.ThrowAsync<UnauthorizedAccessException>(() =>
            _sut.UpdateAsync(
                "evt-1",
                "Hijacked",
                "",
                "2026-12-06T11:00:00Z",
                "2026-12-06T12:00:00Z",
                "",
                "alice",
                isAdmin: false));
    }

    [Fact]
    public async Task UpdateAsync_OwnerCanReschedule()
    {
        var existing = new EventEntity
        {
            Id = "evt-1",
            Title = "Standup",
            OwnerId = "alice",
            StartAtUtc = DateTimeOffset.Parse("2026-12-06T09:00:00Z"),
            EndAtUtc = DateTimeOffset.Parse("2026-12-06T09:30:00Z")
        };
        _repository.GetByIdAsync("evt-1", Arg.Any<CancellationToken>()).Returns(existing);

        var updated = await _sut.UpdateAsync(
            "evt-1",
            "Standup Extended",
            "With demo",
            "2026-12-06T09:00:00Z",
            "2026-12-06T10:00:00Z",
            "Zoom",
            "alice",
            isAdmin: false);

        updated.Title.ShouldBe("Standup Extended");
        updated.Location.ShouldBe("Zoom");
    }

    [Fact]
    public async Task ListAsync_ArchivedOnlyWithoutDates_DefaultsToTwoMonthWindow()
    {
        var expectedTo = _timeProvider.GetUtcNow();
        var expectedFrom = expectedTo.AddMonths(-EventManager.DefaultArchiveHistoryMonths);

        await _sut.ListAsync(null, null, "alice", isAdmin: false, archivedOnly: true);

        await _repository.Received(1).ListAsync(
            expectedFrom,
            expectedTo,
            "alice",
            false,
            true,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SetArchivedAsync_ArchivesAndRestores_WithOwnerAuthorization()
    {
        var existing = new EventEntity { Id = "evt-arch", Title = "Retro", OwnerId = "alice" };
        _repository.GetByIdAsync("evt-arch", Arg.Any<CancellationToken>()).Returns(existing);

        var archived = await _sut.SetArchivedAsync("evt-arch", archived: true, "alice", isAdmin: false);
        archived.ArchivedAtUtc.ShouldBe(_timeProvider.GetUtcNow());

        await Should.ThrowAsync<UnauthorizedAccessException>(() =>
            _sut.SetArchivedAsync("evt-arch", archived: false, "bob", isAdmin: false));

        var restored = await _sut.SetArchivedAsync("evt-arch", archived: false, "admin", isAdmin: true);
        restored.ArchivedAtUtc.ShouldBeNull();
    }

    private sealed class FakeTimeProvider(DateTimeOffset fixedUtc) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => fixedUtc;
    }
}
