using System.Buffers.Binary;
using System.Net;
using System.Net.Http.Headers;
using Google.Protobuf;
using Grpc.Core;
using Grpc.Net.Client;
using Shouldly;
using Tasks.Contracts.V1;

namespace Tasks.IntegrationTests;

public sealed class TaskGrpcIntegrationTests : IClassFixture<TasksApiWebAppFactory>
{
    private readonly TasksApiWebAppFactory _factory;

    public TaskGrpcIntegrationTests(TasksApiWebAppFactory factory)
    {
        _factory = factory;
    }

    private TaskService.TaskServiceClient CreateClient()
    {
        var httpClient = _factory.CreateClient();
        var channel = GrpcChannel.ForAddress(httpClient.BaseAddress!, new GrpcChannelOptions
        {
            HttpClient = httpClient
        });
        return new TaskService.TaskServiceClient(channel);
    }

    [Fact]
    public async Task FullCrudRoundTrip_WorksOverInMemoryGrpcChannel()
    {
        var client = CreateClient();

        var call = client.CreateTaskAsync(new CreateTaskRequest { Title = "Validate .NET 10 gRPC" });
        var createResp = await call.ResponseAsync;
        var trailers = call.GetTrailers();

        createResp.Task.Id.ShouldNotBeNullOrWhiteSpace();
        createResp.Task.Title.ShouldBe("Validate .NET 10 gRPC");
        createResp.Task.Completed.ShouldBeFalse();
        trailers.GetValue("x-grpc-interceptor").ShouldBe("validation-logging");

        var listActive = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = false });
        listActive.Tasks.ShouldContain(t => t.Id == createResp.Task.Id);

        var toggled = await client.ToggleTaskAsync(new ToggleTaskRequest { Id = createResp.Task.Id });
        toggled.Task.Completed.ShouldBeTrue();

        var listWithoutCompleted = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = false });
        listWithoutCompleted.Tasks.ShouldNotContain(t => t.Id == createResp.Task.Id);

        var listWithCompleted = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        listWithCompleted.Tasks.ShouldContain(t => t.Id == createResp.Task.Id && t.Completed);

        var deleted = await client.DeleteTaskAsync(new DeleteTaskRequest { Id = createResp.Task.Id });
        deleted.Deleted.ShouldBeTrue();
    }

    [Fact]
    public async Task CreateTask_EmptyTitle_ReturnsInvalidArgumentStatusCode()
    {
        var client = CreateClient();

        var ex = await Should.ThrowAsync<RpcException>(async () =>
            await client.CreateTaskAsync(new CreateTaskRequest { Title = "   " }));

        ex.StatusCode.ShouldBe(StatusCode.InvalidArgument);
    }

    [Fact]
    public async Task ToggleTask_MissingId_ReturnsNotFoundStatusCode()
    {
        var client = CreateClient();

        var ex = await Should.ThrowAsync<RpcException>(async () =>
            await client.ToggleTaskAsync(new ToggleTaskRequest { Id = "does-not-exist" }));

        ex.StatusCode.ShouldBe(StatusCode.NotFound);
    }

    [Fact]
    public async Task GrpcWebEndpoint_ServesBinaryGrpcWebWithCorsHeaders()
    {
        var httpClient = _factory.CreateClient();
        var payload = new ListTasksRequest { IncludeCompleted = true }.ToByteArray();
        var frame = new byte[5 + payload.Length];
        frame[0] = 0x00;
        BinaryPrimitives.WriteUInt32BigEndian(frame.AsSpan(1, 4), (uint)payload.Length);
        payload.CopyTo(frame, 5);

        using var request = new HttpRequestMessage(HttpMethod.Post, "/tasks.v1.TaskService/ListTasks")
        {
            Version = HttpVersion.Version11,
            Content = new ByteArrayContent(frame)
        };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/grpc-web+proto");
        request.Headers.Add("Origin", "http://127.0.0.1:3000");
        request.Headers.Add("X-Grpc-Web", "1");

        using var response = await httpClient.SendAsync(request);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/grpc-web");
        response.Headers.GetValues("Access-Control-Allow-Origin").ShouldContain("*");
        var exposed = string.Join(",", response.Headers.GetValues("Access-Control-Expose-Headers"));
        exposed.ShouldContain("Grpc-Status");
        exposed.ShouldContain("Grpc-Message");
        exposed.ShouldContain("x-grpc-interceptor");
    }

    [Fact]
    public async Task GrpcWebPreflight_ReturnsCorsPreflightHeaders()
    {
        var httpClient = _factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Options, "/tasks.v1.TaskService/CreateTask");
        request.Headers.Add("Origin", "http://127.0.0.1:3000");
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type,x-grpc-web");

        using var response = await httpClient.SendAsync(request);

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        response.Headers.GetValues("Access-Control-Allow-Origin").ShouldContain("*");
    }
}
