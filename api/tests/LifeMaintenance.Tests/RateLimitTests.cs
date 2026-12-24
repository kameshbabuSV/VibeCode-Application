using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;

namespace LifeMaintenance.Tests;

public class RateLimitedApiFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("RateLimits:Enabled", "true");
    }
}

/// <summary>Request limits: PIN guessing is cut off with a clear message; the uptime check never is.</summary>
public class RateLimitTests(RateLimitedApiFactory api) : IClassFixture<RateLimitedApiFactory>
{
    [Fact]
    public async Task Too_many_PIN_checks_are_refused_with_a_clear_message()
    {
        var user = Guid.NewGuid();
        await api.Owner(user);
        var c = api.As(user);
        var statuses = new List<HttpStatusCode>();
        HttpResponseMessage last = null!;
        for (var i = 0; i < 11; i++)
        {
            last = await c.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin = "0000" });
            statuses.Add(last.StatusCode);
        }
        // The first ten get answers (wrong PIN, then the profile's own lock); the eleventh is turned away.
        Assert.DoesNotContain(HttpStatusCode.TooManyRequests, statuses.Take(10));
        Assert.Equal(HttpStatusCode.TooManyRequests, last.StatusCode);
        Assert.True(last.Headers.Contains("Retry-After"));
        var body = JsonNode.Parse(await last.Content.ReadAsStringAsync())!;
        Assert.Equal("Too many attempts. Wait a minute and try again.", body["error"]!.GetValue<string>());
        Assert.Equal("rate-limited", body["code"]!.GetValue<string>());
    }

    [Fact]
    public async Task The_health_check_is_never_limited()
    {
        var c = api.CreateClient();
        for (var i = 0; i < 150; i++)
            Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/health")).StatusCode);
    }

    [Fact]
    public async Task Normal_use_stays_well_under_the_limit()
    {
        var c = await api.Owner(Guid.NewGuid());
        for (var i = 0; i < 100; i++)
            Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/data")).StatusCode);
    }
}
