using System.Net;
using System.Net.Http.Json;
using Grpc.Net.Client;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Shouldly;
using Tasks.Api.Auth;
using Tasks.Contracts.V1;
using Testcontainers.MsSql;
using Testcontainers.Redis;

namespace Tasks.IntegrationTests;

[Trait("Category", "Docker")]
public sealed class MsSqlRedisTestcontainerTests : IAsyncLifetime
{
    private readonly MsSqlContainer _mssql = new MsSqlBuilder("mcr.microsoft.com/mssql/server:2022-latest").Build();
    private readonly RedisContainer _redis = new RedisBuilder("redis:7-alpine").Build();

    public async Task InitializeAsync()
    {
        await Task.WhenAll(_mssql.StartAsync(), _redis.StartAsync());
    }

    public async Task DisposeAsync()
    {
        await Task.WhenAll(_mssql.DisposeAsync().AsTask(), _redis.DisposeAsync().AsTask());
    }

    [Fact]
    public async Task CreateListAndHealthReady_AgainstEphemeralMsSqlAndRedis()
    {
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:SqlServer"] = _mssql.GetConnectionString(),
                    ["ConnectionStrings:Redis"] = _redis.GetConnectionString()
                });
            });
        });

        var httpClient = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

        var readyResp = await httpClient.GetAsync("/health/ready");
        readyResp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var readyBody = await readyResp.Content.ReadAsStringAsync();
        readyBody.ShouldContain("\"redis\":\"connected\"");

        var loginResp = await httpClient.PostAsJsonAsync("/auth/login", new LoginRequest("admin", "AdminPass123!"));
        loginResp.StatusCode.ShouldBe(HttpStatusCode.OK);

        var channel = GrpcChannel.ForAddress(httpClient.BaseAddress!, new GrpcChannelOptions { HttpClient = httpClient });
        var client = new TaskService.TaskServiceClient(channel);

        var created = await client.CreateTaskAsync(new CreateTaskRequest { Title = "MSSQL + Redis Session Task" });
        created.Task.Title.ShouldBe("MSSQL + Redis Session Task");

        var list = await client.ListTasksAsync(new ListTasksRequest { IncludeCompleted = true });
        list.Tasks.ShouldContain(t => t.Id == created.Task.Id);
    }
}
