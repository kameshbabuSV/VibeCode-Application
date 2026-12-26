using System.Security.Cryptography;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

// Profiles on a login. Everyone in the household signs in with the same email and password, then
// picks their own profile and enters its 4-digit PIN. The first profile created is the admin.
// These endpoints need only the Supabase sign-in; everything else also needs the profile token
// that creating or unlocking a profile returns.

/// <summary>What the profile picker shows. Never includes the PIN.</summary>
public record ProfileCard(string Id, string Name, string Color, string? Avatar, ProfileRole Role, bool HasPin);

public record ProfileList(bool Configured, List<ProfileCard> Profiles);

public class NewProfile
{
    /// <summary>Optional: the web app's id for the profile (one is made up otherwise).</summary>
    public string? Id { get; set; }
    public string Name { get; set; } = "";
    public string Color { get; set; } = "bg-sky-600";
    public string? Avatar { get; set; }
    public decimal? Salary { get; set; }
    public string? Relationship { get; set; }
    public string? Email { get; set; }
    public string Pin { get; set; } = "";
    /// <summary>First profile only: the household's currency and time zone.</summary>
    public CurrencyCode? Currency { get; set; }
    public string? Timezone { get; set; }
}

/// <summary>A PIN to check or set. <see cref="CurrentPin"/>: changing your own PIN from inside your profile.</summary>
public record PinRequest(string Pin, string? CurrentPin = null);

/// <summary>A profile opened on this device: send <see cref="Token"/> as X-Profile-Token from now on.</summary>
public record ProfileSession(string Token, ProfileCard Profile);

public static class ProfileEndpoints
{
    public const int MaxProfiles = 12;
    /// <summary>Wrong PINs in a row before the profile locks for <see cref="LockFor"/>.</summary>
    public const int MaxAttempts = 5;
    public static readonly TimeSpan LockFor = TimeSpan.FromMinutes(15);

    public static ProfileCard Card(Profile p) => new(p.Id, p.Name, p.Color, p.Avatar, p.Role, p.HasPin);

    /// <summary>An error the web app can act on: a message for people and a code for the app.</summary>
    public static IResult Error(int status, string code, string message, object? extra = null) =>
        Results.Json(new Dictionary<string, object?> { ["error"] = message, ["code"] = code, ["detail"] = extra }, statusCode: status);

    public static void MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/profiles").RequireAuthorization().WithTags("Profiles");

        api.MapGet("", async (AppDbContext db, CurrentAccount current) =>
        {
            var account = await db.Accounts.AsNoTracking().SingleAsync(a => a.Id == current.RequireAccount());
            var profiles = await db.Profiles.AsNoTracking().ToListAsync();
            // Admin first, then in the order people joined (ids sort by creation only roughly, so by name).
            return new ProfileList(account.Configured, profiles
                .OrderBy(p => p.Role == ProfileRole.Admin ? 0 : 1).ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
                .Select(Card).ToList());
        }).WithSummary("Profiles on this login, for the profile picker");

        api.MapPost("", async (NewProfile input, AppDbContext db, CurrentAccount current, ProfileTokens tokens) =>
        {
            var accountId = current.RequireAccount();
            var name = input.Name.Trim();
            if (name.Length is 0 or > 80) return Error(400, "invalid", "Enter a name (up to 80 characters).");
            if (!PinHasher.IsValidPin(input.Pin)) return Error(400, "invalid", "The PIN must be 4 digits.");
            if (input.Id is { } id && (string.IsNullOrWhiteSpace(id) || id.Length > 200)) return Error(400, "invalid", "Invalid id.");

            var existing = await db.Profiles.ToListAsync();
            if (existing.Count >= MaxProfiles) return Error(400, "too-many", $"A login can have at most {MaxProfiles} profiles.");
            if (existing.Any(p => string.Equals(p.Name.Trim(), name, StringComparison.OrdinalIgnoreCase)))
                return Error(409, "name-taken", $"There is already a profile called {name}. Pick it from the list instead.");

            var first = existing.Count == 0;
            var account = await db.Accounts.Include(a => a.Settings).SingleAsync(a => a.Id == accountId);
            var profile = new Profile
            {
                Id = input.Id ?? "u" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(7)),
                Role = first ? ProfileRole.Admin : ProfileRole.Member,
                PinHash = PinHasher.Hash(input.Pin),
                Name = name,
                Color = input.Color,
                Avatar = input.Avatar,
                Salary = input.Salary,
                Relationship = input.Relationship,
                Email = first ? account.Email : input.Email?.Trim() ?? "",
            };
            if (existing.Any(p => p.Id == profile.Id)) return Error(409, "invalid", "That id is taken.");
            db.Profiles.Add(profile);

            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            if (first)
            {
                // The first profile finishes the login's setup.
                account.Configured = true;
                account.ConfiguredOn ??= today;
                account.Settings ??= new AccountSettings();
                if (input.Currency is { } currency) account.Settings.Currency = currency;
                if (!string.IsNullOrWhiteSpace(input.Timezone)) account.Settings.Timezone = input.Timezone.Trim();
            }
            else
            {
                // Everyone after the first joins the household (created with the second person).
                var member = new HouseholdMember { UserId = profile.Id, Role = MemberRole.Member, Status = MemberStatus.Active, JoinedOn = today };
                var household = await db.Households.FirstOrDefaultAsync();
                if (household is null)
                {
                    var admin = existing.FirstOrDefault(p => p.Role == ProfileRole.Admin) ?? existing[0];
                    db.Households.Add(new Household
                    {
                        Id = "h" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(7)),
                        Name = "Our household",
                        Members = [new HouseholdMember { UserId = admin.Id, Role = MemberRole.Owner, Status = MemberStatus.Active, JoinedOn = today }, member],
                    });
                }
                else if (household.Members.All(m => m.UserId != profile.Id))
                {
                    household.Members = [.. household.Members, member];
                }
            }

            db.Activity.Add(new ActivityEntry { At = DateTimeOffset.UtcNow, ProfileId = profile.Id, Action = "joined", Collection = "users", RecordId = profile.Id, Label = profile.Name });
            await db.SaveChangesAsync();
            return Results.Ok(new ProfileSession(tokens.Issue(accountId, profile.Id), Card(profile)));
        }).WithSummary("Create a profile with its PIN (the first one becomes the admin) and open it");

        api.MapPost("/{id}/unlock", async (string id, PinRequest body, AppDbContext db, CurrentAccount current, ProfileTokens tokens) =>
        {
            var accountId = current.RequireAccount();
            var profile = await db.Profiles.SingleOrDefaultAsync(p => p.Id == id);
            if (profile is null) return Error(404, "not-found", "That profile no longer exists.");
            if (profile.PinHash is null) return Error(409, "no-pin", $"{profile.Name} has no PIN yet. Set one to continue.");

            var now = DateTimeOffset.UtcNow;
            if (profile.PinLockedUntil is { } until && until > now)
                return Error(423, "locked", LockedMessage(until - now), new { lockedUntil = until });

            if (!PinHasher.IsValidPin(body.Pin) || !PinHasher.Verify(body.Pin, profile.PinHash))
            {
                profile.FailedPinAttempts++;
                if (profile.FailedPinAttempts >= MaxAttempts)
                {
                    profile.FailedPinAttempts = 0;
                    profile.PinLockedUntil = now + LockFor;
                    await db.SaveChangesAsync();
                    return Error(423, "locked", LockedMessage(LockFor), new { lockedUntil = profile.PinLockedUntil });
                }
                await db.SaveChangesAsync();
                var left = MaxAttempts - profile.FailedPinAttempts;
                // If someone else reset this PIN, its owner learns when as soon as their old PIN stops working.
                return Error(400, "wrong-pin", $"Wrong PIN. {left} {(left == 1 ? "try" : "tries")} left.", new { attemptsLeft = left, pinChangedAt = profile.PinChangedAt });
            }

            profile.FailedPinAttempts = 0;
            profile.PinLockedUntil = null;
            await db.SaveChangesAsync();
            return Results.Ok(new ProfileSession(tokens.Issue(accountId, profile.Id), Card(profile)));
        }).WithSummary("Open a profile with its PIN").RequireRateLimiting(RateLimits.Pin);

        api.MapPost("/{id}/pin", async (string id, PinRequest body, HttpContext http, AppDbContext db, CurrentAccount current, ProfileTokens tokens) =>
        {
            var accountId = current.RequireAccount();
            if (!PinHasher.IsValidPin(body.Pin)) return Error(400, "invalid", "The PIN must be 4 digits.");
            var profile = await db.Profiles.SingleOrDefaultAsync(p => p.Id == id);
            if (profile is null) return Error(404, "not-found", "That profile no longer exists.");

            // Two ways, both only for the profile's own person (nobody, the admin included, sets another's PIN):
            // 1. Change PIN: from inside your open profile, with your current PIN.
            // 2. Forgot PIN: on the profile screen, right after entering the account password.
            var reset = true;
            if (body.CurrentPin is not null)
            {
                if (current.ProfileId != profile.Id) return Error(403, "not-yours", "You can only change your own PIN.");
                var now = DateTimeOffset.UtcNow;
                if (profile.PinLockedUntil is { } until && until > now)
                    return Error(423, "locked", LockedMessage(until - now), new { lockedUntil = until });
                if (profile.PinHash is null || !PinHasher.Verify(body.CurrentPin, profile.PinHash))
                {
                    profile.FailedPinAttempts++;
                    if (profile.FailedPinAttempts >= MaxAttempts)
                    {
                        profile.FailedPinAttempts = 0;
                        profile.PinLockedUntil = now + LockFor;
                    }
                    await db.SaveChangesAsync();
                    return Error(400, "wrong-pin", "Your current PIN is incorrect.");
                }
                reset = false; // the owner changing it themselves isn't a "reset" worth warning about
            }
            else if (!SignInProof.IsFresh(http.User, DateTimeOffset.UtcNow))
            {
                return Error(403, "password-required", "Enter the account password to set a new PIN.");
            }

            var replacing = profile.PinHash is not null && reset;
            profile.PinHash = PinHasher.Hash(body.Pin);
            profile.FailedPinAttempts = 0;
            profile.PinLockedUntil = null;
            if (replacing) profile.PinChangedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(new ProfileSession(tokens.Issue(accountId, profile.Id), Card(profile)));
        }).WithSummary("Change your own PIN (with the current PIN) or reset it (after re-entering the account password)").RequireRateLimiting(RateLimits.Pin);
    }

    static string LockedMessage(TimeSpan left)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling(left.TotalMinutes));
        return $"Too many wrong PINs. Try again in {minutes} minute{(minutes == 1 ? "" : "s")}, or use \"Forgot PIN\".";
    }
}
