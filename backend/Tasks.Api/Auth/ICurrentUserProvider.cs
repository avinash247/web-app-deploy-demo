using System.Security.Claims;

namespace Tasks.Api.Auth;

public interface ICurrentUserProvider
{
    bool IsAuthenticated { get; }
    string Username { get; }
    bool IsAdmin { get; }
}

public sealed class HttpCurrentUserProvider(IHttpContextAccessor httpContextAccessor) : ICurrentUserProvider
{
    private ClaimsPrincipal? User => httpContextAccessor.HttpContext?.User;

    public bool IsAuthenticated => User?.Identity?.IsAuthenticated == true;

    public string Username => User?.Identity?.Name ?? string.Empty;

    public bool IsAdmin => User?.IsInRole("Admin") == true;
}
