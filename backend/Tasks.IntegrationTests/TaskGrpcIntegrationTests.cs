using System.Buffers.Binary;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Google.Protobuf;
using Grpc.Core;
using Grpc.Net.Client;
using Microsoft.AspNetCore.Mvc.Testing;
using Shouldly;
using Tasks.Api.Auth;
using Tasks.Contracts.V1;

namespace Tasks.IntegrationTests;

public sealed class TaskGrpcIntegrationTests : IClassFixture<TasksApiWebAppFactory>
{
    private readonly TasksApiWebAppFactory _factory;

    public TaskGrpcIntegrationTests(TasksApiWebAppFactory factory)
    {
        _factory = factory;
    }

    private (HttpClient Http, TaskService.TaskServiceClient Grpc) CreateClientPair()
    {
        var httpClient = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = true
        });
        var channel = GrpcChannel.ForAddress(httpClient.BaseAddress!, new GrpcChannelOptions
        {
            HttpClient = httpClient
        });
        return (httpClient, new TaskService.TaskServiceClient(channel));
    }

    private async Task<(HttpClient Http, TaskService.TaskServiceClient Grpc)> CreateAuthenticatedPairAsync(
        string username,
        string password)
    {
        var (http, grpc) = CreateClientPair();
        var loginResponse = await http.PostAsJsonAsync("/auth/login", new LoginRequest(username, password));
        loginResponse.StatusCode.ShouldBe(HttpStatusCode.OK);
        var setCookie = string.Join(";", loginResponse.Headers.GetValues("Set-Cookie"));
        setCookie.ShouldContain("tasks_auth=");
        setCookie.ToLowerInvariant().ShouldContain("httponly");
        return (http, grpc);
    }

    [Fact]
    public async Task UnauthenticatedCalls_ReturnUnauthorizedAndUnauthenticated()
    {
        var (http, grpc) = CreateClientPair();

        var meResponse = await http.GetAsync("/auth/me");
        meResponse.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var sessionResponse = await http.GetAsync("/auth/session");
        sessionResponse.StatusCode.ShouldBe(HttpStatusCode.OK);
        var sessionBody = await sessionResponse.Content.ReadAsStringAsync();
        sessionBody.ShouldContain("\"authenticated\":false");

        var ex = await Should.ThrowAsync<RpcException>(async () =>
            await grpc.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true }));

        ex.StatusCode.ShouldBe(StatusCode.Unauthenticated);
    }

    [Fact]
    public async Task Login_WithInvalidPassword_ReturnsUnauthorized()
    {
        var (http, _) = CreateClientPair();

        var response = await http.PostAsJsonAsync("/auth/login", new LoginRequest("alice", "bad-password"));

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task FullCrudRoundTrip_AsAdmin_WorksOverInMemoryGrpcChannel()
    {
        var (http, client) = await CreateAuthenticatedPairAsync("admin", "AdminPass123!");

        var me = await http.GetFromJsonAsync<AuthUserResponse>("/auth/me");
        me.ShouldNotBeNull();
        me.Username.ShouldBe("admin");
        me.Role.ShouldBe("Admin");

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

        var logoutResp = await http.PostAsync("/auth/logout", null);
        logoutResp.StatusCode.ShouldBe(HttpStatusCode.OK);

        var afterLogout = await http.GetAsync("/auth/me");
        afterLogout.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task MemberAuthorization_EnforcesRoleAndOwnershipIsolation()
    {
        var (_, adminClient) = await CreateAuthenticatedPairAsync("admin", "AdminPass123!");
        var adminTask = await adminClient.CreateTaskAsync(new CreateTaskRequest { Title = "Admin-only task" });

        var (_, aliceClient) = await CreateAuthenticatedPairAsync("alice", "AlicePass123!");
        var aliceTask = await aliceClient.CreateTaskAsync(new CreateTaskRequest { Title = "Alice task" });

        // Alice only sees her own task, not admin's task
        var aliceList = await aliceClient.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        aliceList.Tasks.ShouldContain(t => t.Id == aliceTask.Task.Id);
        aliceList.Tasks.ShouldNotContain(t => t.Id == adminTask.Task.Id);

        // Alice cannot toggle admin's task (ownership check -> PermissionDenied)
        var toggleOtherEx = await Should.ThrowAsync<RpcException>(async () =>
            await aliceClient.ToggleTaskAsync(new ToggleTaskRequest { Id = adminTask.Task.Id }));
        toggleOtherEx.StatusCode.ShouldBe(StatusCode.PermissionDenied);

        // Alice cannot call DeleteTask ([Authorize(Roles = "Admin")] -> PermissionDenied)
        var deleteEx = await Should.ThrowAsync<RpcException>(async () =>
            await aliceClient.DeleteTaskAsync(new DeleteTaskRequest { Id = aliceTask.Task.Id }));
        deleteEx.StatusCode.ShouldBe(StatusCode.PermissionDenied);

        // Clean up using admin
        await adminClient.DeleteTaskAsync(new DeleteTaskRequest { Id = aliceTask.Task.Id });
        await adminClient.DeleteTaskAsync(new DeleteTaskRequest { Id = adminTask.Task.Id });
    }

    [Fact]
    public async Task CreateTask_EmptyTitle_ReturnsInvalidArgumentStatusCode()
    {
        var (_, client) = await CreateAuthenticatedPairAsync("alice", "AlicePass123!");

        var ex = await Should.ThrowAsync<RpcException>(async () =>
            await client.CreateTaskAsync(new CreateTaskRequest { Title = "   " }));

        ex.StatusCode.ShouldBe(StatusCode.InvalidArgument);
    }

    [Fact]
    public async Task ToggleTask_MissingId_ReturnsNotFoundStatusCode()
    {
        var (_, client) = await CreateAuthenticatedPairAsync("alice", "AlicePass123!");

        var ex = await Should.ThrowAsync<RpcException>(async () =>
            await client.ToggleTaskAsync(new ToggleTaskRequest { Id = "does-not-exist" }));

        ex.StatusCode.ShouldBe(StatusCode.NotFound);
    }

    [Fact]
    public async Task GrpcWebEndpoint_ServesBinaryGrpcWebWithCredentialedCorsHeaders()
    {
        var (httpClient, _) = await CreateAuthenticatedPairAsync("alice", "AlicePass123!");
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
        response.Headers.GetValues("Access-Control-Allow-Origin").ShouldContain("http://127.0.0.1:3000");
        response.Headers.GetValues("Access-Control-Allow-Credentials").ShouldContain("true");
        var exposed = string.Join(",", response.Headers.GetValues("Access-Control-Expose-Headers"));
        exposed.ShouldContain("Grpc-Status");
        exposed.ShouldContain("Grpc-Message");
        exposed.ShouldContain("x-grpc-interceptor");
    }

    [Fact]
    public async Task GrpcWebPreflight_ReturnsCorsPreflightHeadersForAllowedOrigin()
    {
        var (httpClient, _) = CreateClientPair();
        using var request = new HttpRequestMessage(HttpMethod.Options, "/tasks.v1.TaskService/CreateTask");
        request.Headers.Add("Origin", "http://127.0.0.1:3000");
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "content-type,x-grpc-web");

        using var response = await httpClient.SendAsync(request);

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        response.Headers.GetValues("Access-Control-Allow-Origin").ShouldContain("http://127.0.0.1:3000");
        response.Headers.GetValues("Access-Control-Allow-Credentials").ShouldContain("true");
    }

    [Fact]
    public async Task PrometheusMetricsAndReadinessEndpoints_ReturnExpectedPayloads()
    {
        var (httpClient, grpcClient) = await CreateAuthenticatedPairAsync("admin", "AdminPass123!");
        await grpcClient.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });

        var readyResp = await httpClient.GetAsync("/health/ready");
        readyResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var readyBody = await readyResp.Content.ReadAsStringAsync();
        readyBody.ShouldContain("\"status\":\"ready\"");

        var metricsResp = await httpClient.GetAsync("/metrics");
        metricsResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var metricsBody = await metricsResp.Content.ReadAsStringAsync();
        metricsBody.ShouldContain("tasks_operations_total");
    }

    [Fact]
    public async Task SwaggerAndGrpcJsonTranscodingEndpoints_WorkWithHttpOnlyCookie()
    {
        var (httpClient, _) = await CreateAuthenticatedPairAsync("admin", "AdminPass123!");

        var swaggerJsonResp = await httpClient.GetAsync("/swagger/v1/swagger.json");
        swaggerJsonResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var swaggerJson = await swaggerJsonResp.Content.ReadAsStringAsync();
        swaggerJson.ShouldContain("/api/v1/tasks");
        swaggerJson.ShouldContain("/api/v1/events");
        swaggerJson.ShouldContain("/auth/login");

        var swaggerUiResp = await httpClient.GetAsync("/swagger/index.html");
        swaggerUiResp.StatusCode.ShouldBe(HttpStatusCode.OK);

        // Exercise gRPC JSON-transcoded REST endpoints directly with HttpOnly cookie
        var createResp = await httpClient.PostAsJsonAsync("/api/v1/tasks", new
        {
            title = "JSON Transcoded Task",
            priority = 3
        });
        createResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var createdJson = await createResp.Content.ReadAsStringAsync();
        createdJson.ShouldContain("JSON Transcoded Task");

        var listResp = await httpClient.GetAsync("/api/v1/tasks?includeCompleted=true");
        listResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var listJson = await listResp.Content.ReadAsStringAsync();
        listJson.ShouldContain("JSON Transcoded Task");

        // Verify CSRF Origin guard rejects untrusted origins on mutating requests
        using var untrustedReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/tasks")
        {
            Content = JsonContent.Create(new { title = "CSRF attempt" })
        };
        untrustedReq.Headers.Add("Origin", "https://evil.example");
        var untrustedResp = await httpClient.SendAsync(untrustedReq);
        untrustedResp.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task ArchiveAndRestoreTask_RespectsTwoMonthHistoryWindow()
    {
        var (_, client) = await CreateAuthenticatedPairAsync("alice", "AlicePass123!");
        var created = await client.CreateTaskAsync(new CreateTaskRequest
        {
            Title = "Archive Candidate Task",
            Priority = TaskPriority.High
        });

        var archived = await client.ArchiveTaskAsync(new ArchiveTaskRequest
        {
            Id = created.Task.Id,
            Archived = true
        });
        archived.Task.ArchivedAtUtc.ShouldNotBeNullOrWhiteSpace();

        var activeList = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        activeList.Tasks.ShouldNotContain(t => t.Id == created.Task.Id);

        var historyList = await client.ListTasksAsync(new ListTasksRequest
        {
            IncludeCompleted = true,
            ArchivedOnly = true
        });
        historyList.Tasks.ShouldContain(t => t.Id == created.Task.Id);

        var futureWindowStart = DateTimeOffset.UtcNow.AddDays(5).ToString("O");
        var futureWindowEnd = DateTimeOffset.UtcNow.AddDays(10).ToString("O");
        var outsideWindow = await client.ListTasksAsync(new ListTasksRequest
        {
            IncludeCompleted = true,
            ArchivedOnly = true,
            FromUtc = futureWindowStart,
            ToUtc = futureWindowEnd
        });
        outsideWindow.Tasks.ShouldNotContain(t => t.Id == created.Task.Id);

        var restored = await client.ArchiveTaskAsync(new ArchiveTaskRequest
        {
            Id = created.Task.Id,
            Archived = false
        });
        restored.Task.ArchivedAtUtc.ShouldBeEmpty();

        var activeAfterRestore = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        activeAfterRestore.Tasks.ShouldContain(t => t.Id == created.Task.Id);
    }
}
