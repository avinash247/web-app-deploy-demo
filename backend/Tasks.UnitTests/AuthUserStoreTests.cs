using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Shouldly;
using Tasks.Api.Auth;

namespace Tasks.UnitTests;

public sealed class AuthUserStoreTests
{
    [Fact]
    public void ValidateCredentials_ValidSeededUsers_ReturnsExpectedRoles()
    {
        var config = new ConfigurationBuilder().Build();
        var sut = new AuthUserStore(new PasswordHasher<AppUser>(), config, NullLogger<AuthUserStore>.Instance);

        var member = sut.ValidateCredentials("ALICE", "AlicePass123!");
        member.ShouldNotBeNull();
        member.Role.ShouldBe("Member");

        var admin = sut.ValidateCredentials("admin", "AdminPass123!");
        admin.ShouldNotBeNull();
        admin.Role.ShouldBe("Admin");
    }

    [Theory]
    [InlineData("alice", "wrong-password")]
    [InlineData("unknown", "AlicePass123!")]
    [InlineData("", "")]
    public void ValidateCredentials_InvalidCredentials_ReturnsNull(string username, string password)
    {
        var config = new ConfigurationBuilder().Build();
        var sut = new AuthUserStore(new PasswordHasher<AppUser>(), config, NullLogger<AuthUserStore>.Instance);

        sut.ValidateCredentials(username, password).ShouldBeNull();
    }
}
