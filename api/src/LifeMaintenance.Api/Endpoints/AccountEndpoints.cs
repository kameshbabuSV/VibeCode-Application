using System.Reflection;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Storage;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using static LifeMaintenance.Api.Endpoints.ProfileEndpoints;

namespace LifeMaintenance.Api.Endpoints;

/// <summary>The words the admin types to confirm. Checked by the server too, so a stray request can't delete an account.</summary>
public record DeleteAccountRequest(string? Confirm);

// Deleting the whole login: every profile, every record, every uploaded file, and the Supabase
// sign-in itself. Only the admin can do it, with the account password entered in the last
// few minutes and "DELETE" typed out.
public static class AccountEndpoints
{
    public const string ConfirmWord = "DELETE";

    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/account").RequireAuthorization().WithTags("Account");

        api.MapPost("/delete", async (DeleteAccountRequest body, HttpContext http, AppDbContext db, CurrentAccount current,
            SupabaseAdmin supabase, ReceiptStorage storage, ILoggerFactory logs, CancellationToken ct) =>
        {
            var accountId = current.RequireAccount();
            if (current.ProfileId is null) return Error(403, "profile-required", "Choose your profile and enter its PIN.");
            if (!current.IsAdmin) return Error(403, "admin-only", "Only the admin can delete the account.");
            if (!string.Equals(body.Confirm?.Trim(), ConfirmWord, StringComparison.Ordinal))
                return Error(400, "confirm-required", $"Type {ConfirmWord} to confirm.");
            if (!SignInProof.IsFresh(http.User, DateTimeOffset.UtcNow))
                return Error(403, "password-required", "Enter the account password to delete the account.");
            if (supabase.Connected && !supabase.Configured)
                return Error(503, "unavailable", "Account deletion isn't available right now. Try again later.");

            var log = logs.CreateLogger("AccountDeletion");
            var authUserId = await db.Accounts.Where(a => a.Id == accountId).Select(a => a.AuthUserId).SingleAsync(ct);

            // The data and the sign-in go together: if Supabase refuses, nothing is deleted.
            await using (var tx = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null)
            {
                await DeleteDataAsync(db, accountId, ct);
                if (supabase.Configured)
                {
                    try
                    {
                        await supabase.DeleteUserAsync(authUserId, ct);
                    }
                    catch (Exception e)
                    {
                        log.LogError(e, "Deleting the sign-in for account {Account} failed; nothing was deleted", accountId);
                        return Error(502, "delete-failed", "Couldn't delete the account just now. Nothing was deleted — try again in a few minutes.");
                    }
                }
                if (tx is not null) await tx.CommitAsync(ct);
            }

            // Files last: the account is already gone, so a failure here is logged for clean-up rather than undone.
            try
            {
                var files = await storage.DeleteAllAsync(accountId, CancellationToken.None);
                log.LogInformation("Deleted account {Account} and {Files} uploaded files", accountId, files);
            }
            catch (Exception e)
            {
                log.LogError(e, "Account {Account} was deleted but its uploaded files under {Prefix}/ were not; remove them by hand", accountId, accountId);
            }
            return Results.NoContent();
        }).RequireRateLimiting(RateLimits.Sensitive);
    }

    /// <summary>Removes the account row and everything that belongs to it.</summary>
    static async Task DeleteDataAsync(AppDbContext db, Guid accountId, CancellationToken ct)
    {
        if (db.Database.IsRelational())
        {
            // Every account-scoped table has ON DELETE CASCADE to accounts.
            await db.Accounts.IgnoreQueryFilters().Where(a => a.Id == accountId).ExecuteDeleteAsync(ct);
            return;
        }
        // The in-memory test database has no cascades: remove each account-scoped table's rows.
        var removeAll = typeof(AccountEndpoints).GetMethod(nameof(RemoveAll), BindingFlags.NonPublic | BindingFlags.Static)!;
        foreach (var type in db.Model.GetEntityTypes().Select(t => t.ClrType).Where(t => typeof(IAccountScoped).IsAssignableFrom(t)).Distinct())
            removeAll.MakeGenericMethod(type).Invoke(null, [db, accountId]);
        db.Accounts.RemoveRange(db.Accounts.IgnoreQueryFilters().Where(a => a.Id == accountId));
        await db.SaveChangesAsync(ct);
    }

    static void RemoveAll<T>(AppDbContext db, Guid accountId) where T : class, IAccountScoped =>
        db.Set<T>().RemoveRange(db.Set<T>().IgnoreQueryFilters().Where(x => x.AccountId == accountId).ToList());
}
