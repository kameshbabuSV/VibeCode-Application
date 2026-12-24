using System.Security.Claims;
using System.Threading.RateLimiting;
using LifeMaintenance.Api.Endpoints;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;

namespace LifeMaintenance.Api.Auth;

/// <summary>
/// Request limits, so nobody can hammer the API: a generous one for everything (per signed-in user,
/// or per IP address before sign-in), and tighter ones for PIN checks, sensitive actions and uploads.
/// Email sign-in and sign-up are limited by Supabase Auth (its dashboard), not here.
/// </summary>
public static class RateLimits
{
    public const string Pin = "pin";
    public const string Sensitive = "sensitive";
    public const string Uploads = "uploads";

    public const string Message = "Too many attempts. Wait a minute and try again.";

    public static IServiceCollection AddRateLimits(this IServiceCollection services, IConfiguration config)
    {
        // Render's proxy adds the visitor's address as the last X-Forwarded-For entry; only that one is trusted,
        // so a client can't pick its own address by sending the header itself.
        services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            o.ForwardLimit = 1;
            o.KnownNetworks.Clear();
            o.KnownProxies.Clear();
        });

        var enabled = config.GetValue("RateLimits:Enabled", true);
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.OnRejected = async (context, ct) =>
            {
                // Sliding windows don't say when a slot frees up; a minute is the longest wait.
                var seconds = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry) ? (int)Math.Ceiling(retry.TotalSeconds) : 60;
                context.HttpContext.Response.Headers.RetryAfter = seconds.ToString();
                await ProfileEndpoints.Error(429, "rate-limited", Message).ExecuteAsync(context.HttpContext);
            };

            // Everything: per user once signed in, per IP before. The health check (uptime monitor) and the
            // reminder job (its own key) are left alone.
            o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(http =>
            {
                var path = http.Request.Path;
                if (!enabled || path.StartsWithSegments("/api/health") || path.StartsWithSegments("/api/jobs"))
                    return RateLimitPartition.GetNoLimiter("free");
                var user = UserOf(http);
                return user is not null
                    ? RateLimitPartition.GetFixedWindowLimiter($"u:{user}", _ => Window(300, TimeSpan.FromMinutes(1)))
                    : RateLimitPartition.GetFixedWindowLimiter($"ip:{IpOf(http)}", _ => Window(120, TimeSpan.FromMinutes(1)));
            });

            // PIN checks, per IP: on top of the 5-tries lock on each profile, so nobody can work through every profile.
            o.AddPolicy(Pin, http => enabled
                ? RateLimitPartition.GetSlidingWindowLimiter($"ip:{IpOf(http)}", _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = 10, Window = TimeSpan.FromMinutes(1), SegmentsPerWindow = 6, QueueLimit = 0,
                })
                : RateLimitPartition.GetNoLimiter("free"));

            // Deleting the account, test notifications: a handful per user.
            o.AddPolicy(Sensitive, http => enabled
                ? RateLimitPartition.GetFixedWindowLimiter($"u:{UserOf(http) ?? IpOf(http)}", _ => Window(5, TimeSpan.FromMinutes(10)))
                : RateLimitPartition.GetNoLimiter("free"));

            // Receipt uploads.
            o.AddPolicy(Uploads, http => enabled
                ? RateLimitPartition.GetFixedWindowLimiter($"u:{UserOf(http) ?? IpOf(http)}", _ => Window(20, TimeSpan.FromMinutes(1)))
                : RateLimitPartition.GetNoLimiter("free"));
        });
        return services;
    }

    static FixedWindowRateLimiterOptions Window(int permits, TimeSpan window) => new() { PermitLimit = permits, Window = window, QueueLimit = 0 };

    static string? UserOf(HttpContext http) =>
        http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? http.User.FindFirstValue("sub");

    static string IpOf(HttpContext http) => http.Connection.RemoteIpAddress?.ToString() ?? "unknown";
}
