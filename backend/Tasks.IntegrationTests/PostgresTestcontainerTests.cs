using System.Net;
using System.Net.Http.Json;
using Grpc.Net.Client;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Shouldly;
using Tasks.Api.Auth;
using Tasks.Contracts.V1;
using Testcontainers.PostgreSql;

namespace Tasks.IntegrationTests;

[Trait("Category", "Docker")]
public sealed class PostgresTestcontainerTests : IAsyncLifetime
{
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();

    public async Task InitializeAsync() => await _postgres.StartAsync();

    public async Task DisposeAsync() => await _postgres.DisposeAsync();

    [Fact]
    public async Task CreateAndListTasks_AgainstEphemeralPostgresContainer()
    {
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = _postgres.GetConnectionString()
                });
            });
        });

        var httpClient = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var loginResp = await httpClient.PostAsJsonAsync("/auth/login", new LoginRequest("admin", "AdminPass123!"));
        loginResp.StatusCode.ShouldBe(HttpStatusCode.OK);

        var channel = GrpcChannel.ForAddress(httpClient.BaseAddress!, new GrpcChannelOptions { HttpClient = httpClient });
        var client = new TaskService.TaskServiceClient(channel);

        var created = await client.CreateTaskAsync(new CreateTaskRequest { Title = "Testcontainers Postgres" });
        created.Task.Title.ShouldBe("Testcontainers Postgres");

        var list = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        list.Tasks.ShouldContain(t => t.Id == created.Task.Id);
    }
}
