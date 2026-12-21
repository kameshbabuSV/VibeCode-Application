using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Auth;

/// <summary>The login and profile the current request acts for.</summary>
public class CurrentAccount : IAccountContext
{
    public Guid? AccountId { get; set; }
    public Guid ProfileId { get; set; }
    public string Email { get; set; } = "";

    public Guid RequireAccount() => AccountId ?? throw new UnauthorizedAccessException();
}

/// <summary>
/// After the token is validated: finds the account for the Supabase user (creating it on the
/// first call) and picks the acting profile from the X-Profile-Id header (default: the owner).
/// </summary>
public class CurrentAccountMiddleware(RequestDelegate next)
{
    public const string ProfileHeader = "X-Profile-Id";

    public async Task InvokeAsync(HttpContext http, CurrentAccount current, AppDbContext db)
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

            var profiles = await db.Profiles.Where(p => p.AccountId == account.Id).Select(p => new { p.Id, p.IsOwner }).ToListAsync();
            var requested = Guid.TryParse(http.Request.Headers[ProfileHeader], out var pid) ? pid : (Guid?)null;
            current.ProfileId = profiles.FirstOrDefault(p => p.Id == requested)?.Id
                ?? profiles.FirstOrDefault(p => p.IsOwner)?.Id
                ?? Guid.Empty;
        }
        await next(http);
    }
}
