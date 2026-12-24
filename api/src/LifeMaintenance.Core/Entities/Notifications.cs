using System.Text.Json.Serialization;

namespace LifeMaintenance.Core.Entities;

/// <summary>A phone or browser that agreed to receive reminders for one profile (a Web Push subscription).</summary>
public class PushDevice : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    [JsonIgnore] public Guid AccountId { get; set; }
    /// <summary>Who registered it (for the record). Phones get the whole household's reminders, not one profile's.</summary>
    public string ProfileId { get; set; } = "";
    /// <summary>The push service address for this device. Unique: a device belongs to one household at a time.</summary>
    public string Endpoint { get; set; } = "";
    /// <summary>"Show amounts in notifications" switched off on this phone: amounts are left out of what it receives.</summary>
    public bool HideAmounts { get; set; }
    public string P256dh { get; set; } = "";
    public string Auth { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>A reminder already sent, so a rerun of the job never sends it twice.</summary>
public class ReminderLog : IAccountScoped
{
    public long Id { get; set; }
    [JsonIgnore] public Guid AccountId { get; set; }
    public string ProfileId { get; set; } = "";
    /// <summary>What was sent, e.g. "run:2026-12-23" (that day's reminders) or "digest:2026-12-23".</summary>
    public string Key { get; set; } = "";
    public DateTimeOffset At { get; set; } = DateTimeOffset.UtcNow;
}
