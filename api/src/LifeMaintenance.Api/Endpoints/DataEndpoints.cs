using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

// Sync model: the web app works on its own copy of the account's data (so it is fast and keeps
// working offline) and sends what changed. GET /api/data returns everything; POST /api/sync
// applies a batch of changes in one transaction. Records carry the web app's ids, so the same
// change sent twice (a retry after a dropped connection) gives the same result.

public record AccountState(string Email, bool Configured, DateOnly? ConfiguredOn);

/// <summary>Everything on the login, in the web app's AppData shape.</summary>
public class DataSnapshot
{
    public required AccountState Account { get; init; }
    public required List<Profile> Users { get; init; }
    public Household? Household { get; init; }
    public required AccountSettings Settings { get; init; }
    public required List<Bill> Bills { get; init; }
    public required List<BillOccurrence> Occurrences { get; init; }
    public required List<Subscription> Subscriptions { get; init; }
    public required List<Payment> Payments { get; init; }
    public required List<Vehicle> Vehicles { get; init; }
    public required List<FuelLog> FuelLogs { get; init; }
    public required List<MaintenanceRecord> Maintenance { get; init; }
    public required List<VehicleDocument> VehicleDocuments { get; init; }
    public required List<SavingsGoal> SavingsGoals { get; init; }
    public required List<SavingsTransaction> SavingsTransactions { get; init; }
    public required List<CustomReminder> CustomReminders { get; init; }
    public required List<ReminderResolution> ReminderResolutions { get; init; }
    public required List<UpiTransaction> UpiTransactions { get; init; }
    public required List<MerchantMapping> MerchantMappings { get; init; }
    public required List<UpiImportBatch> UpiImports { get; init; }
}

public interface IRecordChanges
{
    IEnumerable<string> Ids { get; }
    int Count { get; }
}

/// <summary>Records to create or replace, and ids to delete, for one collection.</summary>
public class RecordChanges<T> : IRecordChanges where T : IRecord
{
    public List<T> Upsert { get; set; } = [];
    public List<string> Delete { get; set; } = [];
    IEnumerable<string> IRecordChanges.Ids => Upsert.Select(r => r.Id).Concat(Delete);
    int IRecordChanges.Count => Upsert.Count + Delete.Count;
}

public record AccountFlags(bool Configured, DateOnly? ConfiguredOn);

/// <summary>One batch of changes from a device. Every part is optional.</summary>
public class ChangeSet
{
    public AccountFlags? Account { get; set; }
    public AccountSettings? Settings { get; set; }
    /// <summary>The household as it now is; with <see cref="RemoveHousehold"/>, deletes it.</summary>
    public Household? Household { get; set; }
    public bool RemoveHousehold { get; set; }
    public RecordChanges<Profile>? Users { get; set; }
    public RecordChanges<Bill>? Bills { get; set; }
    public RecordChanges<BillOccurrence>? Occurrences { get; set; }
    public RecordChanges<Subscription>? Subscriptions { get; set; }
    public RecordChanges<Payment>? Payments { get; set; }
    public RecordChanges<Vehicle>? Vehicles { get; set; }
    public RecordChanges<FuelLog>? FuelLogs { get; set; }
    public RecordChanges<MaintenanceRecord>? Maintenance { get; set; }
    public RecordChanges<VehicleDocument>? VehicleDocuments { get; set; }
    public RecordChanges<SavingsGoal>? SavingsGoals { get; set; }
    public RecordChanges<SavingsTransaction>? SavingsTransactions { get; set; }
    public RecordChanges<CustomReminder>? CustomReminders { get; set; }
    public RecordChanges<ReminderResolution>? ReminderResolutions { get; set; }
    public RecordChanges<UpiTransaction>? UpiTransactions { get; set; }
    public RecordChanges<MerchantMapping>? MerchantMappings { get; set; }
    public RecordChanges<UpiImportBatch>? UpiImports { get; set; }
}

public static class DataEndpoints
{
    /// <summary>Most records one batch may touch (a first upload of a device's data fits easily).</summary>
    public const int MaxChangesPerBatch = 20_000;

    public static void MapDataEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Data");

        api.MapGet("/data", async (AppDbContext db, CurrentAccount current) =>
        {
            var account = await db.Accounts.AsNoTracking().SingleAsync(a => a.Id == current.RequireAccount());
            return new DataSnapshot
            {
                Account = new AccountState(account.Email, account.Configured, account.ConfiguredOn),
                Users = await db.Profiles.AsNoTracking().ToListAsync(),
                Household = await db.Households.AsNoTracking().FirstOrDefaultAsync(),
                Settings = await db.Settings.AsNoTracking().FirstOrDefaultAsync() ?? new AccountSettings(),
                Bills = await db.Bills.AsNoTracking().ToListAsync(),
                Occurrences = await db.BillOccurrences.AsNoTracking().ToListAsync(),
                Subscriptions = await db.Subscriptions.AsNoTracking().ToListAsync(),
                Payments = await db.Payments.AsNoTracking().ToListAsync(),
                Vehicles = await db.Vehicles.AsNoTracking().ToListAsync(),
                FuelLogs = await db.FuelLogs.AsNoTracking().ToListAsync(),
                Maintenance = await db.Maintenance.AsNoTracking().ToListAsync(),
                VehicleDocuments = await db.VehicleDocuments.AsNoTracking().ToListAsync(),
                SavingsGoals = await db.SavingsGoals.AsNoTracking().ToListAsync(),
                SavingsTransactions = await db.SavingsTransactions.AsNoTracking().ToListAsync(),
                CustomReminders = await db.CustomReminders.AsNoTracking().ToListAsync(),
                ReminderResolutions = await db.ReminderResolutions.AsNoTracking().ToListAsync(),
                UpiTransactions = await db.UpiTransactions.AsNoTracking().ToListAsync(),
                MerchantMappings = await db.MerchantMappings.AsNoTracking().ToListAsync(),
                UpiImports = await db.UpiImports.AsNoTracking().ToListAsync(),
            };
        }).WithSummary("Everything on the login (all profiles, all modules)");

        api.MapPost("/sync", async (ChangeSet changes, AppDbContext db, CurrentAccount current) =>
        {
            var accountId = current.RequireAccount();
            if (Count(changes) > MaxChangesPerBatch)
                return Results.Problem($"Send at most {MaxChangesPerBatch} changes at a time.", statusCode: StatusCodes.Status413PayloadTooLarge);
            if (BadId(changes) is { } bad) return Results.ValidationProblem(new Dictionary<string, string[]> { ["id"] = [bad] });

            if (changes.Account is { } flags)
            {
                var account = await db.Accounts.SingleAsync(a => a.Id == accountId);
                account.Configured = flags.Configured;
                account.ConfiguredOn = flags.ConfiguredOn;
            }
            if (changes.Settings is { } settings)
            {
                var existing = await db.Settings.FirstOrDefaultAsync();
                settings.AccountId = accountId;
                if (existing is null) db.Settings.Add(settings);
                else db.Entry(existing).CurrentValues.SetValues(settings);
            }
            if (changes.RemoveHousehold || changes.Household is not null)
            {
                var existing = await db.Households.FirstOrDefaultAsync();
                var next = changes.RemoveHousehold ? null : changes.Household;
                if (existing is not null && (next is null || existing.Id != next.Id))
                {
                    db.Households.Remove(existing);
                    await db.SaveChangesAsync(); // free the one-per-login slot before adding the new one
                    existing = null;
                }
                if (next is not null)
                {
                    next.AccountId = accountId;
                    if (existing is null) db.Households.Add(next);
                    else db.Entry(existing).CurrentValues.SetValues(next);
                }
            }

            await Apply(db, db.Profiles, changes.Users, accountId);
            await Apply(db, db.Bills, changes.Bills, accountId);
            await Apply(db, db.BillOccurrences, changes.Occurrences, accountId);
            await Apply(db, db.Subscriptions, changes.Subscriptions, accountId);
            // Payments are append-only: once recorded, only the receipt can be attached or removed.
            await Apply(db, db.Payments, changes.Payments, accountId, (saved, sent) => saved.Receipt = sent.Receipt);
            await Apply(db, db.Vehicles, changes.Vehicles, accountId);
            await Apply(db, db.FuelLogs, changes.FuelLogs, accountId);
            await Apply(db, db.Maintenance, changes.Maintenance, accountId);
            await Apply(db, db.VehicleDocuments, changes.VehicleDocuments, accountId);
            await Apply(db, db.SavingsGoals, changes.SavingsGoals, accountId);
            await Apply(db, db.SavingsTransactions, changes.SavingsTransactions, accountId);
            await Apply(db, db.CustomReminders, changes.CustomReminders, accountId);
            await Apply(db, db.ReminderResolutions, changes.ReminderResolutions, accountId);
            await Apply(db, db.UpiTransactions, changes.UpiTransactions, accountId);
            await Apply(db, db.MerchantMappings, changes.MerchantMappings, accountId);
            await Apply(db, db.UpiImports, changes.UpiImports, accountId);

            await db.SaveChangesAsync();
            return Results.Ok(new { savedAt = DateTimeOffset.UtcNow });
        }).WithSummary("Apply a batch of changes from a device (one transaction)");
    }

    /// <summary>Creates or replaces the sent records and deletes the listed ids, within the current login only.</summary>
    static async Task Apply<T>(AppDbContext db, DbSet<T> set, RecordChanges<T>? changes, Guid accountId, Action<T, T>? updateExisting = null)
        where T : class, IRecord
    {
        if (changes is null || (changes.Upsert.Count == 0 && changes.Delete.Count == 0)) return;
        var deleted = changes.Delete.ToHashSet();
        // The query filter limits this to the caller's own rows; an id from another login is simply "not found".
        var ids = changes.Upsert.Select(r => r.Id).Concat(deleted).Distinct().ToList();
        var existing = await set.Where(r => ids.Contains(r.Id)).ToDictionaryAsync(r => r.Id);

        foreach (var id in deleted)
            if (existing.TryGetValue(id, out var row)) set.Remove(row);

        // If a batch repeats an id, the last version wins.
        foreach (var record in changes.Upsert.GroupBy(r => r.Id).Select(g => g.Last()).Where(r => !deleted.Contains(r.Id)))
        {
            record.AccountId = accountId;
            if (!existing.TryGetValue(record.Id, out var saved)) set.Add(record);
            else if (updateExisting is not null) updateExisting(saved, record);
            else db.Entry(saved).CurrentValues.SetValues(record);
        }
    }

    static IEnumerable<IRecordChanges> Parts(ChangeSet c) => new IRecordChanges?[]
    {
        c.Users, c.Bills, c.Occurrences, c.Subscriptions, c.Payments, c.Vehicles, c.FuelLogs, c.Maintenance, c.VehicleDocuments,
        c.SavingsGoals, c.SavingsTransactions, c.CustomReminders, c.ReminderResolutions, c.UpiTransactions, c.MerchantMappings, c.UpiImports,
    }.OfType<IRecordChanges>();

    static int Count(ChangeSet c) => Parts(c).Sum(p => p.Count);

    static string? BadId(ChangeSet c)
    {
        var ids = Parts(c).SelectMany(p => p.Ids);
        if (c.Household is { } h) ids = ids.Append(h.Id);
        return ids.FirstOrDefault(id => string.IsNullOrWhiteSpace(id) || id.Length > 200) is { } bad ? $"Invalid id \"{bad}\"." : null;
    }
}
