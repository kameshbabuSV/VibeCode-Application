using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Auth;

/// <summary>The login and profile the current request acts for.</summary>
public class CurrentAccount : IAccountContext
{
    public Guid? AccountId { get; set; }
    public string Email { get; set; } = "";

    public Guid RequireAccount() => AccountId ?? throw new UnauthorizedAccessException();
}

/// <summary>After the token is validated: finds the account for the Supabase user, creating it on the first call.</summary>
public class CurrentAccountMiddleware(RequestDelegate next)
{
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
        }
        await next(http);
    }
}
