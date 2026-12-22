using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Auth;

/// <summary>The login and profile the current request acts for.</summary>
public class CurrentAccount : IAccountContext
{
    public Guid? AccountId { get; set; }
    public string Email { get; set; } = "";
    /// <summary>The profile opened with its PIN on this device (from the X-Profile-Token header), if any.</summary>
    public string? ProfileId { get; set; }
    public ProfileRole? Role { get; set; }
    public bool IsAdmin => Role == ProfileRole.Admin;

    public Guid RequireAccount() => AccountId ?? throw new UnauthorizedAccessException();
}

/// <summary>After the token is validated: finds the account for the Supabase user (creating it on the first call) and the opened profile.</summary>
public class CurrentAccountMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext http, CurrentAccount current, AppDbContext db, ProfileTokens tokens)
    {
        var sub = http.User.FindFirst("sub")?.Value;
        if (http.User.Identity?.IsAuthenticated == true && Guid.TryParse(sub, out var authUserId))
        {
            var email = http.User.FindFirst("email")?.Value ?? "";
            var account = await db.Accounts.SingleOrDefaultAsync(a => a.AuthUserId == authUserId);
            if (account is null)
            {
                account = new Account { AuthUserId = authUserId, Email = email, Settings = new AccountSettings() };
                db.Accounts.Add(account);
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    // Two first requests raced; the other one created it.
                    db.ChangeTracker.Clear();
                    account = await db.Accounts.SingleAsync(a => a.AuthUserId == authUserId);
                }
            }
            else if (!string.IsNullOrEmpty(email) && account.Email != email)
            {
                account.Email = email;
                await db.SaveChangesAsync();
            }

            current.AccountId = account.Id;
            current.Email = account.Email;

            if (tokens.Read(http.Request.Headers[ProfileTokens.Header], account.Id) is { } profileId)
            {
                // The profile must still exist (an admin may have removed it since).
                var role = await db.Profiles.Where(p => p.Id == profileId).Select(p => (ProfileRole?)p.Role).SingleOrDefaultAsync();
                if (role is not null)
                {
                    current.ProfileId = profileId;
                    current.Role = role;
                }
            }
        }
        await next(http);
    }
}
