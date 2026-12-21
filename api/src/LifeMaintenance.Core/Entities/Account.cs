namespace LifeMaintenance.Core.Entities;

/// <summary>Anything that belongs to one login account. Every query is filtered by it.</summary>
public interface IAccountScoped
{
    Guid AccountId { get; set; }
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
    public bool Configured { get; set; }
    public DateOnly? ConfiguredOn { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public List<Profile> Profiles { get; set; } = [];
    public AccountSettings? Settings { get; set; }
    public Household? Household { get; set; }
}

/// <summary>A person on the login. Called "User" in the web app.</summary>
public class Profile : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public string Name { get; set; } = "";
    public string? Email { get; set; }
    public string Color { get; set; } = "bg-sky-600";
    public string? Avatar { get; set; }
    public decimal? Salary { get; set; }
    public string? Relationship { get; set; }
    /// <summary>The profile that signs in; the one the app opens with.</summary>
    public bool IsOwner { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public class Household : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public string Name { get; set; } = "Our household";
    public ContributionModel ContributionModel { get; set; } = ContributionModel.Assigned;
    public List<HouseholdMember> Members { get; set; } = [];
}

public class HouseholdMember
{
    public Guid HouseholdId { get; set; }
    public Guid ProfileId { get; set; }
    public MemberRole Role { get; set; } = MemberRole.Member;
    public DateOnly? JoinedOn { get; set; }
}

public class AccountSettings : IAccountScoped
{
    public Guid AccountId { get; set; }
    public decimal ImportantThreshold { get; set; } = 1000;
    public int ImportantWindowDays { get; set; } = 30;
    public int TimelineDays { get; set; } = 30;
    public int[] DefaultReminderDays { get; set; } = [3, 1, 0];
    public bool ChannelInApp { get; set; } = true;
    public bool ChannelEmail { get; set; } = true;
    public EmailDigest EmailDigest { get; set; } = EmailDigest.Weekly;
    public string Timezone { get; set; } = "Asia/Kolkata";
    public CurrencyCode Currency { get; set; } = CurrencyCode.INR;
    public DashboardScope DashboardScope { get; set; } = DashboardScope.All;
}
