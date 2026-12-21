using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

// ---- Shapes on the wire (match web/src/types.ts) ----

public record AccountDto(string Email, bool Configured, DateOnly? ConfiguredOn);
public record ProfileDto(Guid Id, string Name, string Email, string Color, string? Avatar, decimal? Salary, string? Relationship, bool IsOwner);
public record HouseholdMemberDto(Guid UserId, MemberRole Role, string Status, DateOnly? JoinedOn);
public record HouseholdDto(Guid Id, string Name, ContributionModel ContributionModel, List<HouseholdMemberDto> Members);
public record ChannelsDto(bool InApp, bool Email);
public record SettingsDto(
    decimal ImportantThreshold, int ImportantWindowDays, int TimelineDays, int[] DefaultReminderDays,
    ChannelsDto Channels, EmailDigest EmailDigest, string Timezone, CurrencyCode Currency, DashboardScope DashboardScope);
public record MeDto(AccountDto Account, Guid? CurrentUserId, List<ProfileDto> Users, HouseholdDto? Household, SettingsDto Settings);

public record ProfileInput(string Name, string? Color, string? Avatar, decimal? Salary, string? Relationship, string? Email);
public record AccountSetupInput(ProfileInput Profile, List<ProfileInput> Members, string? HouseholdName, CurrencyCode Currency, string Timezone);
public record RenameInput(string Name);

public static class AccountEndpoints
{
    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Account");

        api.MapGet("/me", (AppDbContext db, CurrentAccount me) => LoadMe(db, me));

        // First-login setup (the Configure screen): owner profile, members, currency.
        api.MapPost("/account/setup", async (AccountSetupInput input, AppDbContext db, CurrentAccount me) =>
        {
            var account = await db.Accounts.Include(a => a.Settings).SingleAsync(a => a.Id == me.RequireAccount());
            if (account.Configured) return Results.Conflict(new { error = "This account is already set up." });
            if (string.IsNullOrWhiteSpace(input.Profile.Name)) return Results.BadRequest(new { error = "Your name is required." });

            var today = Today(account.Settings);
            var owner = NewProfile(input.Profile, isOwner: true);
            owner.Email = string.IsNullOrWhiteSpace(input.Profile.Email) ? account.Email : input.Profile.Email;
            var members = input.Members.Where(m => !string.IsNullOrWhiteSpace(m.Name)).Select(m => NewProfile(m, false)).ToList();
            db.Profiles.Add(owner);
            db.Profiles.AddRange(members);

            if (members.Count > 0)
            {
                db.Households.Add(new Household
                {
                    Name = string.IsNullOrWhiteSpace(input.HouseholdName) ? "Our household" : input.HouseholdName.Trim(),
                    Members = [new() { ProfileId = owner.Id, Role = MemberRole.Owner, JoinedOn = today },
                               .. members.Select(m => new HouseholdMember { ProfileId = m.Id, Role = MemberRole.Member, JoinedOn = today })],
                });
            }
            account.Settings ??= new AccountSettings();
            account.Settings.Currency = input.Currency;
            account.Settings.Timezone = input.Timezone;
            account.Configured = true;
            account.ConfiguredOn = today;
            await db.SaveChangesAsync();
            me.ProfileId = owner.Id;
            return Results.Ok(await LoadMe(db, me));
        });

        // Each person edits their own profile; email and relationship apply to members only.
        api.MapPut("/profiles/{id:guid}", async (Guid id, ProfileInput input, AppDbContext db) =>
        {
            var p = await db.Profiles.FindAsync(id);
            if (p is null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(input.Name)) return Results.BadRequest(new { error = "Name is required." });
            p.Name = input.Name.Trim();
            p.Color = input.Color ?? p.Color;
            p.Avatar = input.Avatar;
            p.Salary = input.Salary;
            if (!p.IsOwner)
            {
                p.Relationship = input.Relationship;
                p.Email = input.Email;
            }
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(p));
        });

        api.MapPost("/profiles", async (ProfileInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name)) return Results.BadRequest(new { error = "Name is required." });
            var settings = await db.Settings.FirstOrDefaultAsync();
            var member = NewProfile(input, isOwner: false);
            db.Profiles.Add(member);
            var household = await db.Households.Include(h => h.Members).FirstOrDefaultAsync();
            if (household is null)
            {
                var owner = await db.Profiles.FirstAsync(p => p.IsOwner);
                household = new Household { Members = [new() { ProfileId = owner.Id, Role = MemberRole.Owner, JoinedOn = Today(settings) }] };
                db.Households.Add(household);
            }
            household.Members.Add(new HouseholdMember { ProfileId = member.Id, Role = MemberRole.Member, JoinedOn = Today(settings) });
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(member));
        });

        // Removing a member hands their items to the account owner.
        api.MapDelete("/profiles/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var p = await db.Profiles.FindAsync(id);
            if (p is null) return Results.NotFound();
            if (p.IsOwner) return Results.BadRequest(new { error = "The account owner can't be removed." });
            var ownerId = await db.Profiles.Where(x => x.IsOwner).Select(x => x.Id).FirstAsync();
            await ReassignAsync(db.Bills, id, ownerId);
            await ReassignAsync(db.Subscriptions, id, ownerId);
            await ReassignAsync(db.Vehicles, id, ownerId);
            await ReassignAsync(db.SavingsGoals, id, ownerId);
            await db.CustomReminders.Where(r => r.OwnerProfileId == id).ExecuteUpdateAsync(s => s.SetProperty(r => r.OwnerProfileId, ownerId));
            db.Profiles.Remove(p);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        api.MapPut("/household", async (RenameInput input, AppDbContext db) =>
        {
            var h = await db.Households.FirstOrDefaultAsync();
            if (h is null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(input.Name)) return Results.BadRequest(new { error = "Name is required." });
            h.Name = input.Name.Trim();
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        api.MapPut("/settings", async (SettingsDto input, AppDbContext db, CurrentAccount me) =>
        {
            var s = await db.Settings.FirstOrDefaultAsync();
            if (s is null) db.Settings.Add(s = new AccountSettings { AccountId = me.RequireAccount() });
            s.ImportantThreshold = input.ImportantThreshold;
            s.ImportantWindowDays = input.ImportantWindowDays;
            s.TimelineDays = input.TimelineDays;
            s.DefaultReminderDays = input.DefaultReminderDays;
            s.ChannelInApp = input.Channels.InApp;
            s.ChannelEmail = input.Channels.Email;
            s.EmailDigest = input.EmailDigest;
            s.Timezone = input.Timezone;
            s.Currency = input.Currency;
            s.DashboardScope = input.DashboardScope;
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(s));
        });
    }

    static async Task ReassignAsync<T>(DbSet<T> set, Guid from, Guid to) where T : OwnedItem
    {
        await set.Where(x => x.OwnerProfileId == from).ExecuteUpdateAsync(s => s.SetProperty(x => x.OwnerProfileId, to));
        await set.Where(x => x.ResponsibleProfileId == from).ExecuteUpdateAsync(s => s.SetProperty(x => x.ResponsibleProfileId, to));
    }

    static readonly string[] Colors = ["bg-sky-600", "bg-rose-500", "bg-emerald-600", "bg-amber-500", "bg-violet-600", "bg-teal-600"];

    static Profile NewProfile(ProfileInput i, bool isOwner) => new()
    {
        Name = i.Name.Trim(),
        Color = i.Color ?? Colors[Random.Shared.Next(Colors.Length)],
        Avatar = i.Avatar,
        Salary = i.Salary,
        Relationship = isOwner ? null : i.Relationship,
        Email = i.Email,
        IsOwner = isOwner,
    };

    /// <summary>"Today" in the account's time zone, so due dates flip at local midnight.</summary>
    public static DateOnly Today(AccountSettings? s)
    {
        try
        {
            var tz = TimeZoneInfo.FindSystemTimeZoneById(s?.Timezone ?? "Asia/Kolkata");
            return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz));
        }
        catch (TimeZoneNotFoundException)
        {
            return DateOnly.FromDateTime(DateTime.UtcNow);
        }
    }

    public static async Task<MeDto> LoadMe(AppDbContext db, CurrentAccount me)
    {
        var account = await db.Accounts.AsNoTracking().Include(a => a.Settings).SingleAsync(a => a.Id == me.RequireAccount());
        var profiles = await db.Profiles.AsNoTracking().OrderByDescending(p => p.IsOwner).ThenBy(p => p.CreatedAt).ToListAsync();
        var household = await db.Households.AsNoTracking().Include(h => h.Members).FirstOrDefaultAsync();
        return new MeDto(
            new AccountDto(account.Email, account.Configured, account.ConfiguredOn),
            me.ProfileId == Guid.Empty ? profiles.FirstOrDefault()?.Id : me.ProfileId,
            profiles.Select(ToDto).ToList(),
            household is null ? null : new HouseholdDto(household.Id, household.Name, household.ContributionModel,
                household.Members.Select(m => new HouseholdMemberDto(m.ProfileId, m.Role, "active", m.JoinedOn)).ToList()),
            ToDto(account.Settings ?? new AccountSettings()));
    }

    static ProfileDto ToDto(Profile p) => new(p.Id, p.Name, p.Email ?? "", p.Color, p.Avatar, p.Salary, p.Relationship, p.IsOwner);

    static SettingsDto ToDto(AccountSettings s) => new(s.ImportantThreshold, s.ImportantWindowDays, s.TimelineDays, s.DefaultReminderDays,
        new ChannelsDto(s.ChannelInApp, s.ChannelEmail), s.EmailDigest, s.Timezone, s.Currency, s.DashboardScope);
}
