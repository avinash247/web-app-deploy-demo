using Grpc.Core;
using NSubstitute;
using Shouldly;
using Tasks.Api.Auth;
using Tasks.Api.Domain;
using Tasks.Api.Services;
using Tasks.Contracts.V1;

namespace Tasks.UnitTests;

public sealed class TaskGrpcServiceTests
{
    [Fact]
    public async Task ListTasks_MapsDomainEntitiesToProtoItems()
    {
        var repo = Substitute.For<ITaskRepository>();
        var timestamp = new DateTimeOffset(2026, 12, 5, 11, 30, 0, TimeSpan.Zero);
        repo.ListAsync(true, "alice", null, null, false, false, null, null, Arg.Any<CancellationToken>()).Returns(
        [
            new TaskEntity { Id = "1", Title = "Verify Buf", OwnerId = "alice", Priority = 3, Completed = true, CreatedAtUtc = timestamp }
        ]);

        var currentUser = Substitute.For<ICurrentUserProvider>();
        currentUser.IsAuthenticated.Returns(true);
        currentUser.Username.Returns("alice");
        currentUser.IsAdmin.Returns(false);

        var service = new TaskGrpcService(new TaskManager(repo, TimeProvider.System), currentUser);
        var context = Substitute.For<ServerCallContext>();

        var response = await service.ListTasks(new ListTasksRequest { IncludeCompleted = true }, context);

        response.Tasks.Count.ShouldBe(1);
        response.Tasks[0].Id.ShouldBe("1");
        response.Tasks[0].Title.ShouldBe("Verify Buf");
        response.Tasks[0].Completed.ShouldBeTrue();
        response.Tasks[0].CreatedAtUtc.ShouldBe(timestamp.ToString("O"));
    }

    [Fact]
    public async Task ListTasks_UnauthenticatedUser_ThrowsRpcUnauthenticated()
    {
        var repo = Substitute.For<ITaskRepository>();
        var currentUser = Substitute.For<ICurrentUserProvider>();
        currentUser.IsAuthenticated.Returns(false);

        var service = new TaskGrpcService(new TaskManager(repo, TimeProvider.System), currentUser);
        var context = Substitute.For<ServerCallContext>();

        var ex = await Should.ThrowAsync<RpcException>(() =>
            service.ListTasks(new ListTasksRequest { IncludeCompleted = true }, context));

        ex.StatusCode.ShouldBe(StatusCode.Unauthenticated);
    }
}
