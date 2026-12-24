using System.Security.Cryptography;
using System.Text;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using static LifeMaintenance.Api.Endpoints.ProfileEndpoints;

namespace LifeMaintenance.Api.Endpoints;

/// <summary>A browser's push subscription, as PushSubscription.toJSON() gives it.</summary>
public record PushDeviceRequest(string Endpoint, PushKeys? Keys);
public record PushKeys(string P256dh, string Auth);
public record PushEndpointRequest(string Endpoint);

public static class ReminderEndpoints
{
    public const string JobKeyHeader = "X-Job-Key";

    public static void MapReminderEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/push").RequireAuthorization().WithTags("Reminders");

        // The public key browsers need to subscribe. Not secret.
        api.MapGet("/key", (IPushSender push, ReminderOptions options) =>
            push.Configured
                ? Results.Ok(new { publicKey = options.PushPublicKey })
                : Error(503, "push-unavailable", "Phone notifications aren't set up on the server yet."));

        // This device now gets reminders for the opened profile (a device belongs to one profile at a time).
        api.MapPost("/devices", async (PushDeviceRequest body, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            current.RequireAccount();
            if (current.ProfileId is null) return Error(403, "profile-required", "Choose your profile and enter its PIN.");
            if (string.IsNullOrWhiteSpace(body.Endpoint) || !Uri.TryCreate(body.Endpoint, UriKind.Absolute, out var uri) || uri.Scheme != "https"
                || body.Keys is null || string.IsNullOrEmpty(body.Keys.P256dh) || string.IsNullOrEmpty(body.Keys.Auth))
                return Error(400, "invalid-device", "That notification subscription isn't valid.");

            var existing = await db.PushDevices.IgnoreQueryFilters().FirstOrDefaultAsync(d => d.Endpoint == body.Endpoint, ct);
            if (existing is not null) db.PushDevices.Remove(existing);
            db.PushDevices.Add(new PushDevice { ProfileId = current.ProfileId, Endpoint = body.Endpoint, P256dh = body.Keys.P256dh, Auth = body.Keys.Auth });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        api.MapPost("/devices/remove", async (PushEndpointRequest body, AppDbContext db, CurrentAccount current, CancellationToken ct) =>
        {
            current.RequireAccount();
            db.PushDevices.RemoveRange(await db.PushDevices.Where(d => d.Endpoint == body.Endpoint).ToListAsync(ct));
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // "Send a test": proves notifications reach this profile's devices.
        api.MapPost("/test", async (AppDbContext db, CurrentAccount current, IPushSender push, CancellationToken ct) =>
        {
            current.RequireAccount();
            if (current.ProfileId is null) return Error(403, "profile-required", "Choose your profile and enter its PIN.");
            if (!push.Configured) return Error(503, "push-unavailable", "Phone notifications aren't set up on the server yet.");
            var devices = await db.PushDevices.Where(d => d.ProfileId == current.ProfileId).ToListAsync(ct);
            var sent = 0;
            foreach (var d in devices)
            {
                var outcome = await push.SendAsync(d, new PushMessage("Reminders are on", "This is how KleanAspect will remind you about what's due.", "/settings", "test"), ct);
                if (outcome == PushOutcome.Sent) sent++;
                else if (outcome == PushOutcome.Gone) db.PushDevices.Remove(d);
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { sent, devices = devices.Count });
        }).RequireRateLimiting(RateLimits.Sensitive);

        // Called by the scheduler every 15 minutes. Needs the job key; nothing else can start it.
        app.MapPost("/api/jobs/reminders", async (HttpContext http, ReminderOptions options, ReminderJob job, CancellationToken ct) =>
        {
            if (string.IsNullOrEmpty(options.JobKey)) return Results.NotFound();
            var sent = http.Request.Headers[JobKeyHeader].ToString();
            if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(sent), Encoding.UTF8.GetBytes(options.JobKey)))
                return Results.Unauthorized();
            return Results.Ok(await job.RunAsync(ct));
        }).AllowAnonymous().WithTags("Reminders");
    }
}
