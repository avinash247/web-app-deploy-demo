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
    public async Task CreateAsync_TrimsTitleAndPersistsEntity()
    {
        var result = await _sut.CreateAsync("  Ship gRPC contracts  ");

        result.Id.ShouldNotBeNullOrWhiteSpace();
        result.Title.ShouldBe("Ship gRPC contracts");
        result.Completed.ShouldBeFalse();
        result.CreatedAtUtc.ShouldBe(_timeProvider.GetUtcNow());

        await _repository.Received(1).AddAsync(
            Arg.Is<TaskEntity>(e => e.Title == "Ship gRPC contracts" && !e.Completed),
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task CreateAsync_EmptyTitle_ThrowsArgumentException(string title)
    {
        var ex = await Should.ThrowAsync<ArgumentException>(() => _sut.CreateAsync(title));
        ex.Message.ShouldContain("cannot be empty");
        await _repository.DidNotReceive().AddAsync(Arg.Any<TaskEntity>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task CreateAsync_ExceedsMaxLength_ThrowsArgumentException()
    {
        var longTitle = new string('a', TaskManager.MaxTitleLength + 1);
        var ex = await Should.ThrowAsync<ArgumentException>(() => _sut.CreateAsync(longTitle));
        ex.Message.ShouldContain("cannot exceed");
    }

    [Fact]
    public async Task ToggleAsync_FlipsCompletedFlag()
    {
        var entity = new TaskEntity { Id = "task-1", Title = "Write tests", Completed = false };
        _repository.GetByIdAsync("task-1", Arg.Any<CancellationToken>()).Returns(entity);

        var updated = await _sut.ToggleAsync("task-1");

        updated.Completed.ShouldBeTrue();
        await _repository.Received(1).UpdateAsync(entity, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ToggleAsync_UnknownId_ThrowsKeyNotFoundException()
    {
        _repository.GetByIdAsync("missing", Arg.Any<CancellationToken>()).Returns((TaskEntity?)null);

        await Should.ThrowAsync<KeyNotFoundException>(() => _sut.ToggleAsync("missing"));
    }

    private sealed class FakeTimeProvider(DateTimeOffset fixedUtc) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => fixedUtc;
    }
}
