using Microsoft.AspNetCore.Identity;

namespace Tasks.Api.Auth;

public sealed record AppUser(string Username, string PasswordHash, string Role);

public sealed class AuthOptions
{
    public List<AuthUserSeed> Users { get; init; } = [];
}

public sealed class AuthUserSeed
{
    public string Username { get; init; } = string.Empty;
    public string Password { get; init; } = string.Empty;
    public string Role { get; init; } = "Member";
}

public sealed class AuthUserStore
{
    private readonly IPasswordHasher<AppUser> _hasher;
    private readonly Dictionary<string, AppUser> _users;

    public AuthUserStore(
        IPasswordHasher<AppUser> hasher,
        IConfiguration configuration,
        IHostEnvironment environment,
        ILogger<AuthUserStore> logger)
    {
        _hasher = hasher;
        var configured = configuration.GetSection("Auth").Get<AuthOptions>()?.Users ?? [];

        if (configured.Count == 0 && !environment.IsDevelopment())
        {
            throw new InvalidOperationException(
                "Auth:Users must be configured in non-Development environments.");
        }

        var seeds = configured.Count > 0
            ? configured
            : [
                new AuthUserSeed { Username = "alice", Password = "AlicePass123!", Role = "Member" },
                new AuthUserSeed { Username = "admin", Password = "AdminPass123!", Role = "Admin" }
            ];

        if (configured.Count == 0)
        {
            logger.LogWarning("Auth:Users is not configured; using seeded demo accounts (alice, admin).");
        }

        _users = new Dictionary<string, AppUser>(StringComparer.OrdinalIgnoreCase);
        foreach (var seed in seeds)
        {
            if (string.IsNullOrWhiteSpace(seed.Username) || string.IsNullOrWhiteSpace(seed.Password))
            {
                continue;
            }

            var placeholder = new AppUser(seed.Username.Trim(), string.Empty, seed.Role);
            var hash = _hasher.HashPassword(placeholder, seed.Password);
            _users[placeholder.Username] = placeholder with { PasswordHash = hash };
        }
    }

    public AppUser? ValidateCredentials(string username, string password)
    {
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrEmpty(password))
        {
            return null;
        }

        if (!_users.TryGetValue(username.Trim(), out var user))
        {
            return null;
        }

        var result = _hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        return result is PasswordVerificationResult.Success or PasswordVerificationResult.SuccessRehashNeeded
            ? user
            : null;
    }
}
