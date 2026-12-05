using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.EntityFrameworkCore;
using OpenTelemetry.Metrics;
using StackExchange.Redis;
using Tasks.Api.Auth;
using Tasks.Api.Domain;
using Tasks.Api.Infrastructure;
using Tasks.Api.Interceptors;
using Tasks.Api.Observability;
using Tasks.Api.Services;

var builder = WebApplication.CreateBuilder(args);

if (builder.Configuration.GetValue<bool>("Logging:UseJsonConsole") || !builder.Environment.IsDevelopment())
{
    builder.Logging.ClearProviders();
    builder.Logging.AddJsonConsole(options =>
    {
        options.IncludeScopes = true;
        options.TimestampFormat = "yyyy-MM-ddTHH:mm:ss.fffZ";
        options.UseUtcTimestamp = true;
    });
}

builder.WebHost.ConfigureKestrel(options =>
{
    // Support both HTTP/2 (native gRPC) and HTTP/1.1 (gRPC-Web from browsers) on standard HTTP port in dev.
    options.ConfigureEndpointDefaults(listenOptions =>
    {
        listenOptions.Protocols = HttpProtocols.Http1AndHttp2;
    });
});

builder.Services.AddDbContext<TasksDbContext>((sp, options) =>
{
    var config = sp.GetRequiredService<IConfiguration>();
    var sqlServerConn = config.GetConnectionString("SqlServer");
    if (!string.IsNullOrWhiteSpace(sqlServerConn))
    {
        options.UseSqlServer(sqlServerConn, sql => sql.EnableRetryOnFailure());
        return;
    }

    var postgresConn = config.GetConnectionString("Postgres");
    if (!string.IsNullOrWhiteSpace(postgresConn))
    {
        options.UseNpgsql(postgresConn);
        return;
    }

    var sqliteConn = config.GetConnectionString("Sqlite") ?? "Data Source=tasks.db";
    options.UseSqlite(sqliteConn);
});

var redisConn = builder.Configuration.GetConnectionString("Redis");
if (!string.IsNullOrWhiteSpace(redisConn))
{
    var multiplexer = ConnectionMultiplexer.Connect(redisConn);
    builder.Services.AddSingleton<IConnectionMultiplexer>(multiplexer);
    builder.Services.AddStackExchangeRedisCache(options =>
    {
        options.Configuration = redisConn;
        options.InstanceName = "TasksApi:";
    });
    builder.Services.AddDataProtection()
        .SetApplicationName("TasksApi")
        .PersistKeysToStackExchangeRedis(multiplexer, "TasksApi:DataProtectionKeys");
}
else
{
    builder.Services.AddDistributedMemoryCache();
}

builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
builder.Services.AddSingleton<AuthUserStore>();
builder.Services.AddSingleton<RedisTicketStore>();
builder.Services.AddScoped<ICurrentUserProvider, HttpCurrentUserProvider>();
builder.Services.AddScoped<ITaskRepository, EfTaskRepository>();
builder.Services.AddScoped<TaskManager>();

builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "tasks_auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.SlidingExpiration = true;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.Events = new CookieAuthenticationEvents
        {
            OnRedirectToLogin = ctx =>
            {
                ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            },
            OnRedirectToAccessDenied = ctx =>
            {
                ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddOptions<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme)
    .Configure<RedisTicketStore>((options, ticketStore) =>
    {
        options.SessionStore = ticketStore;
    });

builder.Services.AddAuthorization();

builder.Services.AddOpenTelemetry()
    .WithMetrics(metrics => metrics
        .AddAspNetCoreInstrumentation()
        .AddMeter(TasksTelemetry.MeterName)
        .AddPrometheusExporter());

builder.Services.AddGrpc(options =>
{
    options.Interceptors.Add<ValidationLoggingInterceptor>();
});
builder.Services.AddGrpcReflection();

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>();
if (allowedOrigins is null || allowedOrigins.Length == 0)
{
    allowedOrigins = ["http://127.0.0.1:3000", "http://localhost:3000"];
}

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.WithOrigins(allowedOrigins)
              .AllowCredentials()
              .AllowAnyMethod()
              .AllowAnyHeader()
              .WithExposedHeaders("Grpc-Status", "Grpc-Message", "Grpc-Encoding", "Grpc-Accept-Encoding", "x-grpc-interceptor");
    });
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<TasksDbContext>();
    db.Database.EnsureCreated();
}

app.UseRouting();
app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();
app.UseGrpcWeb(new GrpcWebOptions { DefaultEnabled = true });

app.MapAuthEndpoints();
app.MapGrpcService<TaskGrpcService>().EnableGrpcWeb().RequireCors("AllowFrontend");
app.MapPrometheusScrapingEndpoint("/metrics").AllowAnonymous();

if (app.Environment.IsDevelopment())
{
    app.MapGrpcReflectionService();
}

app.MapGet("/health/live", () => Results.Ok(new { status = "ok" })).AllowAnonymous();

static async Task<IResult> CheckReadinessAsync(TasksDbContext db, IServiceProvider sp, CancellationToken ct)
{
    var dbReady = await db.Database.CanConnectAsync(ct);
    if (!dbReady)
    {
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }

    var redis = sp.GetService<IConnectionMultiplexer>();
    if (redis is not null)
    {
        try
        {
            await redis.GetDatabase().PingAsync();
        }
        catch
        {
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    return Results.Ok(new { status = "ready", redis = redis is not null ? "connected" : "in-memory" });
}

app.MapGet("/health/ready", CheckReadinessAsync).AllowAnonymous();
app.MapGet("/healthz", CheckReadinessAsync).AllowAnonymous();

app.Run();

public partial class Program;
