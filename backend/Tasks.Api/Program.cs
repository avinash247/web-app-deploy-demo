using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.StackExchangeRedis;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Caching.StackExchangeRedis;
using Microsoft.Extensions.Options;
using Microsoft.OpenApi.Models;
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

builder.Services.AddSingleton(sp =>
{
    var redisConn = sp.GetRequiredService<IConfiguration>().GetConnectionString("Redis");
    if (string.IsNullOrWhiteSpace(redisConn))
    {
        return new RedisConnectionHolder(null);
    }

    var options = ConfigurationOptions.Parse(redisConn);
    options.AbortOnConnectFail = false;
    return new RedisConnectionHolder(ConnectionMultiplexer.Connect(options));
});

builder.Services.AddSingleton<IDistributedCache>(sp =>
{
    var holder = sp.GetRequiredService<RedisConnectionHolder>();
    if (holder.Multiplexer is not null)
    {
        return new RedisCache(Options.Create(new RedisCacheOptions
        {
            ConnectionMultiplexerFactory = () => Task.FromResult(holder.Multiplexer),
            InstanceName = "TasksApi:"
        }));
    }

    return new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions()));
});

builder.Services.AddDataProtection().SetApplicationName("TasksApi");
builder.Services.AddOptions<KeyManagementOptions>()
    .Configure<RedisConnectionHolder>((options, holder) =>
    {
        if (holder.Multiplexer is not null)
        {
            options.XmlRepository = new RedisXmlRepository(
                () => holder.Multiplexer.GetDatabase(),
                "TasksApi:DataProtectionKeys");
        }
    });

builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
builder.Services.AddSingleton<AuthUserStore>();
builder.Services.AddSingleton<RedisTicketStore>();
builder.Services.AddScoped<ICurrentUserProvider, HttpCurrentUserProvider>();
builder.Services.AddScoped<ITaskRepository, EfTaskRepository>();
builder.Services.AddScoped<TaskManager>();
builder.Services.AddScoped<IEventRepository, EfEventRepository>();
builder.Services.AddScoped<EventManager>();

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

var loginPermitLimit = builder.Configuration.GetValue("RateLimiting:LoginPermitPerMinute", 30);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth-login", httpContext =>
    {
        var ip = httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        return RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = loginPermitLimit,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        });
    });
});

builder.Services.AddOpenTelemetry()
    .WithMetrics(metrics => metrics
        .AddAspNetCoreInstrumentation()
        .AddMeter(TasksTelemetry.MeterName)
        .AddPrometheusExporter());

builder.Services.AddGrpc(options =>
{
    options.Interceptors.Add<ValidationLoggingInterceptor>();
}).AddJsonTranscoding();
builder.Services.AddGrpcReflection();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddGrpcSwagger();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "Nudge API (task-event-manager-flow)",
        Version = "v1",
        Description = "Nudge (task-event-manager-flow) gRPC + gRPC-Web + JSON-transcoded REST endpoints behind Envoy API Gateway."
    });
});

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>();
if (allowedOrigins is null || allowedOrigins.Length == 0)
{
    allowedOrigins =
    [
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:8080",
        "http://localhost:8080"
    ];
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
app.UseRateLimiter();

var allowedOriginSet = new HashSet<string>(allowedOrigins, StringComparer.OrdinalIgnoreCase);
app.Use(async (context, next) =>
{
    if ((HttpMethods.IsPost(context.Request.Method) ||
         HttpMethods.IsPut(context.Request.Method) ||
         HttpMethods.IsPatch(context.Request.Method) ||
         HttpMethods.IsDelete(context.Request.Method)) &&
        context.Request.Headers.TryGetValue("Origin", out var originValues))
    {
        var origin = originValues.FirstOrDefault();
        if (!string.IsNullOrEmpty(origin) && !allowedOriginSet.Contains(origin))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
    }

    await next();
});

if (app.Configuration.GetValue("Swagger:Enabled", app.Environment.IsDevelopment()))
{
    app.UseSwagger();
    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint("/swagger/v1/swagger.json", "Nudge API v1");
        options.RoutePrefix = "swagger";
    });
}

app.UseAuthentication();
app.UseAuthorization();
app.UseGrpcWeb(new GrpcWebOptions { DefaultEnabled = true });

app.MapAuthEndpoints();
app.MapGrpcService<TaskGrpcService>().EnableGrpcWeb().RequireCors("AllowFrontend");
app.MapGrpcService<EventGrpcService>().EnableGrpcWeb().RequireCors("AllowFrontend");
app.MapPrometheusScrapingEndpoint("/metrics").AllowAnonymous();

if (app.Environment.IsDevelopment())
{
    app.MapGrpcReflectionService();
}

app.MapGet("/health/live", () => Results.Ok(new { status = "ok" })).AllowAnonymous();

static async Task<IResult> CheckReadinessAsync(TasksDbContext db, RedisConnectionHolder redisHolder, CancellationToken ct)
{
    var dbReady = await db.Database.CanConnectAsync(ct);
    if (!dbReady)
    {
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }

    var redis = redisHolder.Multiplexer;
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

public sealed record RedisConnectionHolder(IConnectionMultiplexer? Multiplexer);

public partial class Program;
