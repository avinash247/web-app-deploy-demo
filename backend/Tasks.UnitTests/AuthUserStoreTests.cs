using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Shouldly;
using Tasks.Api.Auth;

namespace Tasks.UnitTests;

public sealed class AuthUserStoreTests
{
    [Fact]
    public void ValidateCredentials_ValidSeededUsers_InDevelopment_ReturnsExpectedRoles()
    {
        var config = new ConfigurationBuilder().Build();
        var env = new FakeHostEnvironment { EnvironmentName = Environments.Development };
        var sut = new AuthUserStore(new PasswordHasher<AppUser>(), config, env, NullLogger<AuthUserStore>.Instance);

        var member = sut.ValidateCredentials("ALICE", "AlicePass123!");
        member.ShouldNotBeNull();
        member.Role.ShouldBe("Member");

        var admin = sut.ValidateCredentials("admin", "AdminPass123!");
        admin.ShouldNotBeNull();
        admin.Role.ShouldBe("Admin");
    }

    [Fact]
    public void Constructor_InProductionWithoutConfiguredUsers_ThrowsInvalidOperationException()
    {
        var config = new ConfigurationBuilder().Build();
        var env = new FakeHostEnvironment { EnvironmentName = Environments.Production };

        Should.Throw<InvalidOperationException>(() =>
            new AuthUserStore(new PasswordHasher<AppUser>(), config, env, NullLogger<AuthUserStore>.Instance));
    }

    [Theory]
    [InlineData("alice", "wrong-password")]
    [InlineData("unknown", "AlicePass123!")]
    [InlineData("", "")]
    public void ValidateCredentials_InvalidCredentials_ReturnsNull(string username, string password)
    {
        var config = new ConfigurationBuilder().Build();
        var env = new FakeHostEnvironment { EnvironmentName = Environments.Development };
        var sut = new AuthUserStore(new PasswordHasher<AppUser>(), config, env, NullLogger<AuthUserStore>.Instance);

        sut.ValidateCredentials(username, password).ShouldBeNull();
    }

    private sealed class FakeHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "Tasks.Api";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
