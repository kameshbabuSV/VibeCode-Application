using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

namespace LifeMaintenance.Core.Entities;

// The records below mirror the web app's types.ts field for field, so the same JSON is used
// on the wire and in the database. Ids are the web app's own string ids ("b_x1y2z3"): records
// are created on a device (possibly offline) and then synced, so the device picks the id.
// Every key is (account_id, id), so ids only need to be unique within one login.

/// <summary>Anything that belongs to one login account. Every query is filtered by it.</summary>
public interface IAccountScoped
{
    Guid AccountId { get; set; }
}

/// <summary>An account-scoped record with the web app's id.</summary>
public interface IRecord : IAccountScoped
{
    string Id { get; set; }
}

/// <summary>Base for synced records: the account id is set by the server, never read from or sent to clients.</summary>
public abstract class Record : IRecord
{
    public string Id { get; set; } = "";
    [JsonIgnore] public Guid AccountId { get; set; }
}

/// <summary>
/// One login (email). Created the first time a Supabase user calls the API.
/// Holds several profiles (the owner plus members such as a spouse).
/// </summary>
public class Account
{
    public Guid Id { get; set; } = Guid.NewGuid();
    /// <summary>The Supabase Auth user id (the token's "sub" claim).</summary>
    public Guid AuthUserId { get; set; }
    public string Email { get; set; } = "";
    /// <summary>First-login setup (profiles, currency) is done.</summary>
    public bool Configured { get; set; }
    public DateOnly? ConfiguredOn { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public AccountSettings? Settings { get; set; }
}

/// <summary>
/// A person on the login. Called "User" in the web app. Everyone shares the email login; each
/// person opens their own profile with a 4-digit PIN. The first profile is the admin.
/// </summary>
public class Profile : Record
{
    public ProfileRole Role { get; set; } = ProfileRole.Member;
    /// <summary>PBKDF2 hash of the PIN. Never sent to clients.</summary>
    [JsonIgnore] public string? PinHash { get; set; }
    [JsonIgnore] public int FailedPinAttempts { get; set; }
    [JsonIgnore] public DateTimeOffset? PinLockedUntil { get; set; }
    /// <summary>When the PIN was last replaced with "Forgot PIN" (null if never). Shown when the old PIN is tried.</summary>
    [JsonIgnore] public DateTimeOffset? PinChangedAt { get; set; }
    /// <summary>Profiles brought over from before PINs existed have none until their owner sets one.</summary>
    [NotMapped] public bool HasPin => PinHash is not null;
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Color { get; set; } = "bg-sky-600";
    public string? Avatar { get; set; }
    public decimal? Salary { get; set; }
    public string? Relationship { get; set; }
    /// <summary>When this person finished or skipped the product tour (null: show it on their next visit).</summary>
    public DateTimeOffset? TourSeenAt { get; set; }
    /// <summary>Where other members can pay this person back (Settle up's "Pay via UPI").</summary>
    public string? UpiId { get; set; }
    /// <summary>When this person's daily reminders go out, "HH:mm" in the household's time zone. Null: 09:00.</summary>
    public string? ReminderTime { get; set; }
    /// <summary>Leave amounts out of phone notifications (they show on the lock screen).</summary>
    public bool HideNotificationAmounts { get; set; }
    /// <summary>This person's reminder email. Null: the household default (settings).</summary>
    public EmailDigest? EmailDigest { get; set; }
    /// <summary>This person's look (light/dark, text size, colour theme), on every device they use. Null: the defaults.</summary>
    public ProfileAppearance? Appearance { get; set; }
}

/// <summary>How the app looks for one person. Spelled like the web app; unknown values fall back to the defaults.</summary>
public class ProfileAppearance
{
    static readonly string[] Themes = ["light", "dark", "system"];
    static readonly string[] TextSizes = ["normal", "large"];
    static readonly string[] Palettes = ["ocean", "forest", "sunset", "grape", "blossom", "cloud", "mint", "lavender", "sand"];

    public string Theme { get; set; } = "light";
    public string TextSize { get; set; } = "normal";
    public string Palette { get; set; } = "ocean";

    /// <summary>Keeps only values the app knows, so nothing odd is stored or sent to other devices.</summary>
    public static ProfileAppearance? Clean(ProfileAppearance? a) => a is null ? null : new()
    {
        Theme = Themes.Contains(a.Theme) ? a.Theme : "light",
        TextSize = TextSizes.Contains(a.TextSize) ? a.TextSize : "normal",
        Palette = Palettes.Contains(a.Palette) ? a.Palette : "ocean",
    };
}

/// <summary>At most one per login; created when a second profile is added.</summary>
public class Household : Record
{
    public string Name { get; set; } = "Our household";
    public List<HouseholdMember> Members { get; set; } = [];
    public ContributionModel ContributionModel { get; set; } = ContributionModel.Assigned;
}

public class HouseholdMember
{
    public string UserId { get; set; } = "";
    public MemberRole Role { get; set; } = MemberRole.Member;
    public MemberStatus Status { get; set; } = MemberStatus.Active;
    public DateOnly? JoinedOn { get; set; }
}

public class AccountSettings : IAccountScoped
{
    [JsonIgnore] public Guid AccountId { get; set; }
    public decimal ImportantThreshold { get; set; } = 1000;
    public int ImportantWindowDays { get; set; } = 30;
    public int TimelineDays { get; set; } = 30;
    public int[] DefaultReminderDays { get; set; } = [3, 1, 0];
    public NotificationChannels Channels { get; set; } = new();
    public EmailDigest EmailDigest { get; set; } = EmailDigest.Weekly;
    public string Timezone { get; set; } = "Asia/Kolkata";
    /// <summary>"HH:mm" in Timezone: when phones get the day's reminders (and emails go). Null: 09:00.</summary>
    public string? ReminderTime { get; set; }
    public CurrencyCode Currency { get; set; } = CurrencyCode.INR;
    public DashboardScope? DashboardScope { get; set; }
}

public class NotificationChannels
{
    public bool InApp { get; set; } = true;
    public bool Email { get; set; } = true;
}
