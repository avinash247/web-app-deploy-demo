using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.EntityFrameworkCore;
using Tasks.Api.Domain;
using Tasks.Api.Infrastructure;
using Tasks.Api.Interceptors;
using Tasks.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    // Support both HTTP/2 (native gRPC) and HTTP/1.1 (gRPC-Web from browsers) on standard HTTP port in dev.
    options.ConfigureEndpointDefaults(listenOptions =>
    {
        listenOptions.Protocols = HttpProtocols.Http1AndHttp2;
    });
});

var postgresConn = builder.Configuration.GetConnectionString("Postgres");
if (!string.IsNullOrWhiteSpace(postgresConn))
{
    builder.Services.AddDbContext<TasksDbContext>(options => options.UseNpgsql(postgresConn));
}
else
{
    var sqliteConn = builder.Configuration.GetConnectionString("Sqlite") ?? "Data Source=tasks.db";
    builder.Services.AddDbContext<TasksDbContext>(options => options.UseSqlite(sqliteConn));
}

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<ITaskRepository, EfTaskRepository>();
builder.Services.AddScoped<TaskManager>();

builder.Services.AddGrpc(options =>
{
    options.Interceptors.Add<ValidationLoggingInterceptor>();
});
builder.Services.AddGrpcReflection();

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.AllowAnyOrigin()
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
app.UseGrpcWeb(new GrpcWebOptions { DefaultEnabled = true });

app.MapGrpcService<TaskGrpcService>().EnableGrpcWeb().RequireCors("AllowFrontend");
app.MapGrpcReflectionService();
app.MapGet("/healthz", () => Results.Ok(new { status = "ok" }));

app.Run();

public partial class Program;
