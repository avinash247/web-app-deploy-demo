using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Tasks.Api.Observability;

namespace Tasks.Api.Auth;

public sealed record LoginRequest(string Username, string Password);
public sealed record AuthUserResponse(string Username, string Role);

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/auth").WithTags("Auth").RequireCors("AllowFrontend");

        group.MapPost("/login", async (LoginRequest request, AuthUserStore userStore, HttpContext httpContext) =>
        {
            var user = userStore.ValidateCredentials(request.Username, request.Password);
            if (user is null)
            {
                TasksTelemetry.OperationsCounter.Add(1,
                    new KeyValuePair<string, object?>("operation", "login"),
                    new KeyValuePair<string, object?>("outcome", "denied"));
                return Results.Unauthorized();
            }

            var claims = new List<Claim>
            {
                new(ClaimTypes.Name, user.Username),
                new(ClaimTypes.NameIdentifier, user.Username),
                new(ClaimTypes.Role, user.Role)
            };

            var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
            var principal = new ClaimsPrincipal(identity);

            await httpContext.SignInAsync(
                CookieAuthenticationDefaults.AuthenticationScheme,
                principal,
                new AuthenticationProperties
                {
                    IsPersistent = true,
                    AllowRefresh = true
                });

            TasksTelemetry.OperationsCounter.Add(1,
                new KeyValuePair<string, object?>("operation", "login"),
                new KeyValuePair<string, object?>("outcome", "success"));

            return Results.Ok(new AuthUserResponse(user.Username, user.Role));
        }).RequireRateLimiting("auth-login");

        group.MapPost("/logout", async (HttpContext httpContext) =>
        {
            await httpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            TasksTelemetry.OperationsCounter.Add(1,
                new KeyValuePair<string, object?>("operation", "logout"),
                new KeyValuePair<string, object?>("outcome", "success"));
            return Results.Ok(new { signedOut = true });
        });

        group.MapGet("/me", (ClaimsPrincipal user) =>
        {
            var username = user.Identity?.Name ?? string.Empty;
            var role = user.FindFirstValue(ClaimTypes.Role) ?? "Member";
            return Results.Ok(new AuthUserResponse(username, role));
        }).RequireAuthorization();

        group.MapGet("/session", (ClaimsPrincipal user) =>
        {
            if (user.Identity?.IsAuthenticated != true || string.IsNullOrWhiteSpace(user.Identity.Name))
            {
                return Results.Ok(new { authenticated = false, user = (AuthUserResponse?)null });
            }

            var role = user.FindFirstValue(ClaimTypes.Role) ?? "Member";
            return Results.Ok(new
            {
                authenticated = true,
                user = new AuthUserResponse(user.Identity.Name, role)
            });
        });

        return endpoints;
    }
}
