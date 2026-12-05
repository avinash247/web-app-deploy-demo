using NSubstitute;
using Shouldly;
using Tasks.Api.Domain;

namespace Tasks.UnitTests;

public sealed class TaskManagerTests
{
    private readonly ITaskRepository _repository = Substitute.For<ITaskRepository>();
    private readonly FakeTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 5, 10, 0, 0, TimeSpan.Zero));
    private readonly TaskManager _sut;

    public TaskManagerTests()
    {
        _sut = new TaskManager(_repository, _timeProvider);
        _repository.AddAsync(Arg.Any<TaskEntity>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<TaskEntity>());
        _repository.UpdateAsync(Arg.Any<TaskEntity>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<TaskEntity>());
    }

    [Fact]
    public async Task CreateAsync_TrimsTitleAndPersistsEntityWithOwner()
    {
        var result = await _sut.CreateAsync("  Ship gRPC contracts  ", "alice");

        result.Id.ShouldNotBeNullOrWhiteSpace();
        result.Title.ShouldBe("Ship gRPC contracts");
        result.OwnerId.ShouldBe("alice");
        result.Completed.ShouldBeFalse();
        result.CreatedAtUtc.ShouldBe(_timeProvider.GetUtcNow());

        await _repository.Received(1).AddAsync(
            Arg.Is<TaskEntity>(e => e.Title == "Ship gRPC contracts" && e.OwnerId == "alice" && !e.Completed),
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task CreateAsync_EmptyTitle_ThrowsArgumentException(string title)
    {
        var ex = await Should.ThrowAsync<ArgumentException>(() => _sut.CreateAsync(title, "alice"));
        ex.Message.ShouldContain("cannot be empty");
        await _repository.DidNotReceive().AddAsync(Arg.Any<TaskEntity>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task CreateAsync_ExceedsMaxLength_ThrowsArgumentException()
    {
        var longTitle = new string('a', TaskManager.MaxTitleLength + 1);
        var ex = await Should.ThrowAsync<ArgumentException>(() => _sut.CreateAsync(longTitle, "alice"));
        ex.Message.ShouldContain("cannot exceed");
    }

    [Fact]
    public async Task ListAsync_ScopesMemberToOwnTasks_AndAllowsAdminAllTasks()
    {
        await _sut.ListAsync(true, "alice", isAdmin: false);
        await _repository.Received(1).ListAsync(true, "alice", Arg.Any<CancellationToken>());

        await _sut.ListAsync(false, "admin", isAdmin: true);
        await _repository.Received(1).ListAsync(false, null, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ToggleAsync_FlipsCompletedFlag_ForOwner()
    {
        var entity = new TaskEntity { Id = "task-1", Title = "Write tests", OwnerId = "alice", Completed = false };
        _repository.GetByIdAsync("task-1", Arg.Any<CancellationToken>()).Returns(entity);

        var updated = await _sut.ToggleAsync("task-1", "alice", isAdmin: false);

        updated.Completed.ShouldBeTrue();
        await _repository.Received(1).UpdateAsync(entity, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ToggleAsync_DifferentMember_ThrowsUnauthorizedAccessException()
    {
        var entity = new TaskEntity { Id = "task-1", Title = "Admin secret", OwnerId = "admin", Completed = false };
        _repository.GetByIdAsync("task-1", Arg.Any<CancellationToken>()).Returns(entity);

        await Should.ThrowAsync<UnauthorizedAccessException>(() =>
            _sut.ToggleAsync("task-1", "alice", isAdmin: false));
    }

    [Fact]
    public async Task ToggleAsync_AdminCanToggleOtherUsersTask()
    {
        var entity = new TaskEntity { Id = "task-1", Title = "Alice task", OwnerId = "alice", Completed = false };
        _repository.GetByIdAsync("task-1", Arg.Any<CancellationToken>()).Returns(entity);

        var updated = await _sut.ToggleAsync("task-1", "admin", isAdmin: true);

        updated.Completed.ShouldBeTrue();
    }

    [Fact]
    public async Task ToggleAsync_UnknownId_ThrowsKeyNotFoundException()
    {
        _repository.GetByIdAsync("missing", Arg.Any<CancellationToken>()).Returns((TaskEntity?)null);

        await Should.ThrowAsync<KeyNotFoundException>(() => _sut.ToggleAsync("missing", "alice", isAdmin: false));
    }

    private sealed class FakeTimeProvider(DateTimeOffset fixedUtc) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => fixedUtc;
    }
}
