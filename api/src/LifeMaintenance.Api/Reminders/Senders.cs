using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LifeMaintenance.Core.Entities;
using WebPush;

namespace LifeMaintenance.Api.Reminders;

/// <summary>Settings for reminders. Keys live in user-secrets locally and in Render's environment when hosted.</summary>
public class ReminderOptions
{
    /// <summary>VAPID key pair for Web Push (generate once with: dotnet run -- --generate-vapid-keys).</summary>
    public string? PushPublicKey { get; set; }
    public string? PushPrivateKey { get; set; }
    /// <summary>Contact for push services: the app's address or a mailto: link.</summary>
    public string PushSubject { get; set; } = "https://kleanaspect.app";
    /// <summary>Resend API key for reminder emails.</summary>
    public string? ResendApiKey { get; set; }
    /// <summary>Sender, e.g. "KleanAspect &lt;reminders@send.kleanaspect.app&gt;" (the domain must be verified in Resend).</summary>
    public string? EmailFrom { get; set; }
    /// <summary>The web app's address, for links in notifications and emails.</summary>
    public string AppUrl { get; set; } = "http://localhost:5173";
    /// <summary>The secret the scheduler sends (X-Job-Key) to run the reminder job.</summary>
    public string? JobKey { get; set; }
    /// <summary>How often the API checks for due reminders by itself (0 turns it off and leaves it to the scheduler endpoint).</summary>
    public int CheckEveryMinutes { get; set; } = 5;
}

public enum PushOutcome { Sent, Gone, Failed }

public interface IPushSender
{
    bool Configured { get; }
    Task<PushOutcome> SendAsync(PushDevice device, PushMessage message, CancellationToken ct);
}

public interface IEmailSender
{
    bool Configured { get; }
    Task SendAsync(string to, EmailMessage message, CancellationToken ct);
}

/// <summary>Web Push (VAPID): works in Chrome, Edge, Firefox, Android and installed iPhone web apps.</summary>
public class WebPushSender(ReminderOptions options, ILogger<WebPushSender> log) : IPushSender
{
    readonly WebPushClient _client = new();
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public bool Configured => !string.IsNullOrEmpty(options.PushPublicKey) && !string.IsNullOrEmpty(options.PushPrivateKey);

    public async Task<PushOutcome> SendAsync(PushDevice device, PushMessage message, CancellationToken ct)
    {
        try
        {
            var vapid = new VapidDetails(options.PushSubject, options.PushPublicKey, options.PushPrivateKey);
            var payload = JsonSerializer.Serialize(new { title = message.Title, body = message.Body, url = message.Url, tag = message.Tag }, Json);
            await _client.SendNotificationAsync(new PushSubscription(device.Endpoint, device.P256dh, device.Auth), payload, vapid, ct);
            return PushOutcome.Sent;
        }
        catch (WebPushException e) when (e.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
        {
            return PushOutcome.Gone; // the person turned notifications off or uninstalled: forget the device
        }
        catch (Exception e)
        {
            log.LogWarning(e, "Push to device {Device} failed", device.Id);
            return PushOutcome.Failed;
        }
    }
}

/// <summary>Sends email through Resend's HTTP API.</summary>
public class ResendEmailSender(HttpClient http, ReminderOptions options) : IEmailSender
{
    public bool Configured => !string.IsNullOrEmpty(options.ResendApiKey) && !string.IsNullOrEmpty(options.EmailFrom);

    public async Task SendAsync(string to, EmailMessage message, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails")
        {
            Content = JsonContent.Create(new { from = options.EmailFrom, to = new[] { to }, subject = message.Subject, html = message.Html, text = message.Text }),
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.ResendApiKey);
        using var res = await http.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException($"Resend refused the email ({(int)res.StatusCode}): {await res.Content.ReadAsStringAsync(ct)}");
    }
}
