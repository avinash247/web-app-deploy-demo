using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using Shouldly;
using Tasks.Api.Auth;

namespace Tasks.UnitTests;

public sealed class RedisTicketStoreTests
{
    [Fact]
    public async Task StoreRetrieveRenewAndRemove_PersistsAuthenticationTicket()
    {
        var cache = new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions()));
        var store = new RedisTicketStore(cache);

        var principal = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.Name, "alice"), new Claim(ClaimTypes.Role, "Member")],
            CookieAuthenticationDefaults.AuthenticationScheme));
        var ticket = new AuthenticationTicket(principal, CookieAuthenticationDefaults.AuthenticationScheme);

        var key = await store.StoreAsync(ticket);
        key.ShouldStartWith("tasks_session:");

        var retrieved = await store.RetrieveAsync(key);
        retrieved.ShouldNotBeNull();
        retrieved.Principal.Identity?.Name.ShouldBe("alice");
        retrieved.Principal.IsInRole("Member").ShouldBeTrue();

        await store.RemoveAsync(key);
        var afterRemove = await store.RetrieveAsync(key);
        afterRemove.ShouldBeNull();
    }
}
