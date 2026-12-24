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

/// <summary>The profile the data was read for.</summary>
public record MeState(string ProfileId, ProfileRole Role);

/// <summary>Everything on the login, in the web app's AppData shape.</summary>
public class DataSnapshot
{
    public required AccountState Account { get; init; }
    public required MeState Me { get; init; }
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
    public required List<Income> Incomes { get; init; }
    public required List<ReminderResolution> ReminderResolutions { get; init; }
    public required List<UpiTransaction> UpiTransactions { get; init; }
    public required List<MerchantMapping> MerchantMappings { get; init; }
    public required List<UpiImportBatch> UpiImports { get; init; }
    public required List<Budget> Budgets { get; init; }
    public required List<HouseholdDocument> Documents { get; init; }
    public required List<SettleEntry> SettleEntries { get; init; }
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
    public RecordChanges<Income>? Incomes { get; set; }
    public RecordChanges<ReminderResolution>? ReminderResolutions { get; set; }
    public RecordChanges<UpiTransaction>? UpiTransactions { get; set; }
    public RecordChanges<MerchantMapping>? MerchantMappings { get; set; }
    public RecordChanges<UpiImportBatch>? UpiImports { get; set; }
    public RecordChanges<Budget>? Budgets { get; set; }
    public RecordChanges<HouseholdDocument>? Documents { get; set; }
    public RecordChanges<SettleEntry>? SettleEntries { get; set; }
}

public static class DataEndpoints
{
    /// <summary>Most records one batch may touch (a first upload of a device's data fits easily).</summary>
    public const int MaxChangesPerBatch = 20_000;

    static IResult ProfileRequired() => ProfileEndpoints.Error(403, "profile-required", "Choose your profile and enter its PIN.");

    public static void MapDataEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Data");

        api.MapGet("/data", async (AppDbContext db, CurrentAccount current) =>
        {
            var accountId = current.RequireAccount();
            if (current.ProfileId is not { } me) return ProfileRequired();
            var account = await db.Accounts.AsNoTracking().SingleAsync(a => a.Id == accountId);
            var see = await Visibility.LoadAsync(db, me);
            return Results.Ok(new DataSnapshot
            {
                Account = new AccountState(account.Email, account.Configured, account.ConfiguredOn),
                Me = new MeState(me, current.Role!.Value),
                Users = await db.Profiles.AsNoTracking().ToListAsync(),
                Household = await db.Households.AsNoTracking().FirstOrDefaultAsync(),
                Settings = await db.Settings.AsNoTracking().FirstOrDefaultAsync() ?? new AccountSettings(),
                Bills = see.Filter(await db.Bills.AsNoTracking().ToListAsync()),
                Occurrences = see.Filter(await db.BillOccurrences.AsNoTracking().ToListAsync()),
                Subscriptions = see.Filter(await db.Subscriptions.AsNoTracking().ToListAsync()),
                Payments = see.Filter(await db.Payments.AsNoTracking().ToListAsync()),
                Vehicles = see.Filter(await db.Vehicles.AsNoTracking().ToListAsync()),
                FuelLogs = see.Filter(await db.FuelLogs.AsNoTracking().ToListAsync()),
                Maintenance = see.Filter(await db.Maintenance.AsNoTracking().ToListAsync()),
                VehicleDocuments = see.Filter(await db.VehicleDocuments.AsNoTracking().ToListAsync()),
                SavingsGoals = see.Filter(await db.SavingsGoals.AsNoTracking().ToListAsync()),
                SavingsTransactions = see.Filter(await db.SavingsTransactions.AsNoTracking().ToListAsync()),
                CustomReminders = see.Filter(await db.CustomReminders.AsNoTracking().ToListAsync()),
                Incomes = see.Filter(await db.Incomes.AsNoTracking().ToListAsync()),
                ReminderResolutions = await db.ReminderResolutions.AsNoTracking().ToListAsync(),
                UpiTransactions = see.Filter(await db.UpiTransactions.AsNoTracking().ToListAsync()),
                MerchantMappings = await db.MerchantMappings.AsNoTracking().ToListAsync(),
                UpiImports = await db.UpiImports.AsNoTracking().ToListAsync(),
                Budgets = await db.Budgets.AsNoTracking().ToListAsync(),
                Documents = see.Filter(await db.Documents.AsNoTracking().ToListAsync()),
                SettleEntries = await db.SettleEntries.AsNoTracking().ToListAsync(),
            });
        }).WithSummary("Everything on the login this profile may see (all modules)");

        api.MapPost("/sync", async (ChangeSet changes, AppDbContext db, CurrentAccount current) =>
        {
            var accountId = current.RequireAccount();
            if (current.ProfileId is not { } me) return ProfileRequired();
            if (Count(changes) > MaxChangesPerBatch)
                return Results.Problem($"Send at most {MaxChangesPerBatch} changes at a time.", statusCode: StatusCodes.Status413PayloadTooLarge);
            if (BadId(changes) is { } bad) return Results.ValidationProblem(new Dictionary<string, string[]> { ["id"] = [bad] });
            var admin = current.IsAdmin;

            // Settings, setup flags and the household are the admin's; members' copies of them are ignored.
            if (admin && changes.Account is { } flags)
            {
                var account = await db.Accounts.SingleAsync(a => a.Id == accountId);
                account.Configured = flags.Configured;
                account.ConfiguredOn = flags.ConfiguredOn;
            }
            if (admin && changes.Settings is { } settings)
            {
                var existing = await db.Settings.FirstOrDefaultAsync();
                settings.AccountId = accountId;
                if (existing is null) db.Settings.Add(settings);
                else db.Entry(existing).CurrentValues.SetValues(settings);
            }
            if (admin && (changes.RemoveHousehold || changes.Household is not null))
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

            var see = await Visibility.LoadAsync(db, me);
            // A device's first upload of older data would flood the history: summarise it instead.
            var log = new ActivityLog(me, DateTimeOffset.UtcNow, await ItemNames.LoadAsync(db, changes), detailed: Count(changes) <= 200);

            // Profiles: people edit their own; the admin edits and removes anyone (but not themselves).
            // Roles and PINs never change through sync. New profiles normally come from POST /api/profiles;
            // the admin may also bring over PIN-less ones from a device's older data.
            var removedProfiles = await Apply(db, db.Profiles, changes.Users, accountId, new Rules<Profile>
            {
                CanWrite = (saved, sent) => saved is null ? admin : sent.Id == me || admin,
                CanDelete = saved => admin && saved.Id != me,
                Prepare = (saved, sent) =>
                {
                    sent.Role = saved?.Role ?? ProfileRole.Member;
                    sent.PinHash = saved?.PinHash;
                    sent.FailedPinAttempts = saved?.FailedPinAttempts ?? 0;
                    sent.PinLockedUntil = saved?.PinLockedUntil;
                    sent.PinChangedAt = saved?.PinChangedAt;
                    // Once seen, the tour stays seen (an older device can't bring it back by syncing).
                    sent.TourSeenAt ??= saved?.TourSeenAt;
                    sent.Appearance = ProfileAppearance.Clean(sent.Appearance);
                },
            }, log.For<Profile>("users", p => (p.Name, null, null), deleted: "removed"));

            var n = log.Names;
            await Apply(db, db.Bills, changes.Bills, accountId, see.Rules<Bill>(), log.For<Bill>("bills", b => (b.Name, null, n.PrivateTo(b))));
            await Apply(db, db.BillOccurrences, changes.Occurrences, accountId, see.Rules<BillOccurrence>());
            await Apply(db, db.Subscriptions, changes.Subscriptions, accountId, see.Rules<Subscription>(), log.For<Subscription>("subscriptions", x => (x.Name, null, n.PrivateTo(x))));
            // Payments are append-only: once recorded, only the receipt and who owes for it (Settle up) can change.
            await Apply(db, db.Payments, changes.Payments, accountId, see.Rules<Payment>((saved, sent) =>
                {
                    saved.Receipt = sent.Receipt;
                    saved.OnBehalfOfUserId = sent.OnBehalfOfUserId;
                    saved.OwingQuery = sent.OwingQuery;
                }),
                log.For<Payment>("payments", p => (n.Item(p.ItemKind == PaymentItemKind.Bill ? "bill" : "subscription", p.ItemId), p.Amount, n.PrivateToOf(p.ItemKind == PaymentItemKind.Bill ? "bill" : "subscription", p.ItemId)), added: "paid", updated: "updated the receipt of"));
            await Apply(db, db.Vehicles, changes.Vehicles, accountId, see.Rules<Vehicle>(), log.For<Vehicle>("vehicles", v => (v.Name, null, n.PrivateTo(v))));
            await Apply(db, db.FuelLogs, changes.FuelLogs, accountId, see.Rules<FuelLog>(), log.For<FuelLog>("fuelLogs", f => (n.Item("vehicle", f.VehicleId), f.TotalCost, n.PrivateToOf("vehicle", f.VehicleId))));
            await Apply(db, db.Maintenance, changes.Maintenance, accountId, see.Rules<MaintenanceRecord>(), log.For<MaintenanceRecord>("maintenance", m => ($"{m.Title} · {n.Item("vehicle", m.VehicleId)}", m.Cost, n.PrivateToOf("vehicle", m.VehicleId))));
            await Apply(db, db.VehicleDocuments, changes.VehicleDocuments, accountId, see.Rules<VehicleDocument>(), log.For<VehicleDocument>("vehicleDocuments", d => ($"{d.Label} · {n.Item("vehicle", d.VehicleId)}", null, n.PrivateToOf("vehicle", d.VehicleId))));
            await Apply(db, db.SavingsGoals, changes.SavingsGoals, accountId, see.Rules<SavingsGoal>(), log.For<SavingsGoal>("savingsGoals", g => (g.Name, null, n.PrivateTo(g))));
            await Apply(db, db.SavingsTransactions, changes.SavingsTransactions, accountId, see.Rules<SavingsTransaction>(),
                log.For<SavingsTransaction>("savingsTransactions", t => (n.Item("goal", t.GoalId), t.Type == SavingsTransactionType.Withdrawal ? -t.Amount : t.Amount, n.PrivateToOf("goal", t.GoalId))));
            await Apply(db, db.CustomReminders, changes.CustomReminders, accountId, see.Rules<CustomReminder>(), log.For<CustomReminder>("customReminders", c => (c.Title, null, c.IsPrivate ? c.OwnerUserId : null)));
            await Apply(db, db.Incomes, changes.Incomes, accountId, see.Rules<Income>(), log.For<Income>("incomes", x => (x.Source, x.Amount, x.IsPrivate ? x.OwnerUserId : null)));
            await Apply(db, db.ReminderResolutions, changes.ReminderResolutions, accountId);
            await Apply(db, db.UpiTransactions, changes.UpiTransactions, accountId, see.Rules<UpiTransaction>());
            await Apply(db, db.MerchantMappings, changes.MerchantMappings, accountId);
            await Apply(db, db.UpiImports, changes.UpiImports, accountId, activity: log.For<UpiImportBatch>("upiImports", u => (u.FileName, u.RowCount, null), added: "imported"));
            await Apply(db, db.Budgets, changes.Budgets, accountId, activity: log.For<Budget>("budgets", b => (b.Category is { } c ? LifeMaintenance.Core.EnumText.Format(typeof(UpiCategory), c) : "all spending", b.MonthlyLimit, null)));
            await Apply(db, db.Documents, changes.Documents, accountId, see.Rules<HouseholdDocument>(), log.For<HouseholdDocument>("documents", d => (d.Title, null, d.IsPrivate ? d.OwnerUserId : null)));
            await Apply(db, db.SettleEntries, changes.SettleEntries, accountId, activity: log.For<SettleEntry>("settleEntries",
                e => (e.Kind == SettleKind.Settlement ? $"settle-up payment from {n.Profile(e.PaidByUserId)} to {n.Profile(e.ForUserId)}" : $"{e.Title} · paid by {n.Profile(e.PaidByUserId)} for {n.Profile(e.ForUserId)}", e.Amount, null)));
            log.Summarise(Count(changes));
            db.Activity.AddRange(log.Entries);

            // A removed person's private records go with them: nobody else may see them.
            if (removedProfiles.Count > 0) await DeletePrivateRecordsOf(db, removedProfiles);

            await db.SaveChangesAsync();
            return Results.Ok(new { savedAt = DateTimeOffset.UtcNow });
        }).WithSummary("Apply a batch of changes from a device (one transaction)");

        api.MapGet("/activity", async (AppDbContext db, CurrentAccount current, int? limit) =>
        {
            current.RequireAccount();
            if (current.ProfileId is not { } me) return ProfileRequired();
            var take = Math.Clamp(limit ?? 100, 1, 500);
            return Results.Ok(await db.Activity.AsNoTracking()
                .Where(a => a.PrivateTo == null || a.PrivateTo == me)
                .OrderByDescending(a => a.At).ThenByDescending(a => a.Id)
                .Take(take).ToListAsync());
        }).WithSummary("Recent changes in the household (other people's private items left out)");
    }

    /// <summary>What one profile may do to a collection's records.</summary>
    public class Rules<T> where T : class, IRecord
    {
        /// <summary>False for records this profile must not see (stored or sent): they are left alone.</summary>
        public Func<T, bool>? CanSee { get; init; }
        /// <summary>Whether a change (to <c>saved</c>, or a new record when it is null) is allowed.</summary>
        public Func<T?, T, bool>? CanWrite { get; init; }
        public Func<T, bool>? CanDelete { get; init; }
        /// <summary>Adjusts the sent record before it is saved (e.g. keeps server-only fields).</summary>
        public Action<T?, T>? Prepare { get; init; }
        /// <summary>Replaces the normal "overwrite every field" for existing records.</summary>
        public Action<T, T>? UpdateExisting { get; init; }
    }

    /// <summary>
    /// Creates or replaces the sent records and deletes the listed ids, within the current login only.
    /// Changes the rules don't allow are skipped (not refused), so one stale edit can't block a device's
    /// other changes forever. Returns the ids deleted.
    /// </summary>
    static async Task<List<string>> Apply<T>(AppDbContext db, DbSet<T> set, RecordChanges<T>? changes, Guid accountId, Rules<T>? rules = null, ActivityLog.Writer<T>? activity = null)
        where T : class, IRecord
    {
        var removed = new List<string>();
        if (changes is null || (changes.Upsert.Count == 0 && changes.Delete.Count == 0)) return removed;
        rules ??= new Rules<T>();
        var canSee = rules.CanSee ?? (_ => true);
        var deleted = changes.Delete.ToHashSet();
        // The query filter limits this to the caller's own rows; an id from another login is simply "not found".
        var ids = changes.Upsert.Select(r => r.Id).Concat(deleted).Distinct().ToList();
        var existing = await set.Where(r => ids.Contains(r.Id)).ToDictionaryAsync(r => r.Id);

        foreach (var id in deleted)
        {
            if (!existing.TryGetValue(id, out var row) || !canSee(row) || rules.CanDelete?.Invoke(row) == false) continue;
            set.Remove(row);
            removed.Add(id);
            activity?.Deleted(row);
        }

        // If a batch repeats an id, the last version wins.
        foreach (var record in changes.Upsert.GroupBy(r => r.Id).Select(g => g.Last()).Where(r => !deleted.Contains(r.Id)))
        {
            var saved = existing.GetValueOrDefault(record.Id);
            if ((saved is not null && !canSee(saved)) || !canSee(record) || rules.CanWrite?.Invoke(saved, record) == false) continue;
            record.AccountId = accountId;
            rules.Prepare?.Invoke(saved, record);
            if (saved is null)
            {
                set.Add(record);
                activity?.Added(record);
            }
            else
            {
                if (rules.UpdateExisting is not null) rules.UpdateExisting(saved, record);
                else db.Entry(saved).CurrentValues.SetValues(record);
                if (db.Entry(saved).State == EntityState.Modified) activity?.Updated(record);
            }
        }
        return removed;
    }

    static async Task DeletePrivateRecordsOf(AppDbContext db, List<string> profiles)
    {
        var bills = await db.Bills.Where(b => b.IsPrivate && profiles.Contains(b.OwnerUserId)).ToListAsync();
        var subs = await db.Subscriptions.Where(s => s.IsPrivate && profiles.Contains(s.OwnerUserId)).ToListAsync();
        var vehicles = await db.Vehicles.Where(v => v.IsPrivate && profiles.Contains(v.OwnerUserId)).ToListAsync();
        var goals = await db.SavingsGoals.Where(g => g.IsPrivate && profiles.Contains(g.OwnerUserId)).ToListAsync();
        var billIds = bills.Select(b => b.Id).ToList();
        var subIds = subs.Select(s => s.Id).ToList();
        var vehicleIds = vehicles.Select(v => v.Id).ToList();
        var goalIds = goals.Select(g => g.Id).ToList();

        db.RemoveRange(bills);
        db.RemoveRange(subs);
        db.RemoveRange(vehicles);
        db.RemoveRange(goals);
        db.RemoveRange(await db.BillOccurrences.Where(o => billIds.Contains(o.BillId)).ToListAsync());
        db.RemoveRange(await db.Payments.Where(p =>
            (p.ItemKind == PaymentItemKind.Bill && billIds.Contains(p.ItemId)) || (p.ItemKind == PaymentItemKind.Subscription && subIds.Contains(p.ItemId))).ToListAsync());
        db.RemoveRange(await db.FuelLogs.Where(f => vehicleIds.Contains(f.VehicleId)).ToListAsync());
        db.RemoveRange(await db.Maintenance.Where(m => vehicleIds.Contains(m.VehicleId)).ToListAsync());
        db.RemoveRange(await db.VehicleDocuments.Where(d => vehicleIds.Contains(d.VehicleId)).ToListAsync());
        db.RemoveRange(await db.SavingsTransactions.Where(t => goalIds.Contains(t.GoalId)).ToListAsync());
        db.RemoveRange(await db.CustomReminders.Where(c => c.IsPrivate && profiles.Contains(c.OwnerUserId)).ToListAsync());
        db.RemoveRange(await db.Incomes.Where(x => x.IsPrivate && profiles.Contains(x.OwnerUserId)).ToListAsync());
        db.RemoveRange(await db.UpiTransactions.Where(u => u.IsPrivate && profiles.Contains(u.PaidByUserId)).ToListAsync());
        db.RemoveRange(await db.Documents.Where(d => d.IsPrivate && profiles.Contains(d.OwnerUserId)).ToListAsync());
        db.RemoveRange(await db.Activity.Where(a => a.PrivateTo != null && profiles.Contains(a.PrivateTo)).ToListAsync());
    }

    static IEnumerable<IRecordChanges> Parts(ChangeSet c) => new IRecordChanges?[]
    {
        c.Users, c.Bills, c.Occurrences, c.Subscriptions, c.Payments, c.Vehicles, c.FuelLogs, c.Maintenance, c.VehicleDocuments,
        c.SavingsGoals, c.SavingsTransactions, c.CustomReminders, c.Incomes, c.ReminderResolutions, c.UpiTransactions, c.MerchantMappings, c.UpiImports,
        c.Budgets, c.Documents, c.SettleEntries,
    }.OfType<IRecordChanges>();

    static int Count(ChangeSet c) => Parts(c).Sum(p => p.Count);

    static string? BadId(ChangeSet c)
    {
        var ids = Parts(c).SelectMany(p => p.Ids);
        if (c.Household is { } h) ids = ids.Append(h.Id);
        return ids.FirstOrDefault(id => string.IsNullOrWhiteSpace(id) || id.Length > 200) is { } bad ? $"Invalid id \"{bad}\"." : null;
    }
}

/// <summary>Which records one profile may see: everything except other people's private records and what hangs off them.</summary>
public class Visibility
{
    public required string Me { get; init; }
    HashSet<string> _bills = [], _subscriptions = [], _vehicles = [], _goals = [];

    /// <summary>Reads the ids of the parent records hidden from <paramref name="me"/> (as stored before this request's changes).</summary>
    public static async Task<Visibility> LoadAsync(AppDbContext db, string me) => new()
    {
        Me = me,
        _bills = (await db.Bills.Where(x => x.IsPrivate && x.OwnerUserId != me).Select(x => x.Id).ToListAsync()).ToHashSet(),
        _subscriptions = (await db.Subscriptions.Where(x => x.IsPrivate && x.OwnerUserId != me).Select(x => x.Id).ToListAsync()).ToHashSet(),
        _vehicles = (await db.Vehicles.Where(x => x.IsPrivate && x.OwnerUserId != me).Select(x => x.Id).ToListAsync()).ToHashSet(),
        _goals = (await db.SavingsGoals.Where(x => x.IsPrivate && x.OwnerUserId != me).Select(x => x.Id).ToListAsync()).ToHashSet(),
    };

    public bool CanSee(IRecord r) => r switch
    {
        IPrivatable p when p.IsPrivate && p.PrivateTo != Me => false,
        Bill b => !_bills.Contains(b.Id),
        Subscription s => !_subscriptions.Contains(s.Id),
        Vehicle v => !_vehicles.Contains(v.Id),
        SavingsGoal g => !_goals.Contains(g.Id),
        BillOccurrence o => !_bills.Contains(o.BillId),
        Payment p => !(p.ItemKind == PaymentItemKind.Bill ? _bills : _subscriptions).Contains(p.ItemId),
        FuelLog f => !_vehicles.Contains(f.VehicleId),
        MaintenanceRecord m => !_vehicles.Contains(m.VehicleId),
        VehicleDocument d => !_vehicles.Contains(d.VehicleId),
        SavingsTransaction t => !_goals.Contains(t.GoalId),
        _ => true,
    };

    public List<T> Filter<T>(List<T> records) where T : IRecord => records.Where(r => CanSee(r)).ToList();

    /// <summary>
    /// Sync rules: hidden records are untouchable, and only a record's owner may turn it private
    /// (so nobody can hide someone else's bill from the rest of the household).
    /// </summary>
    public DataEndpoints.Rules<T> Rules<T>(Action<T, T>? updateExisting = null) where T : class, IRecord => new()
    {
        CanSee = r => CanSee(r),
        CanWrite = (saved, sent) => !(sent is IPrivatable { IsPrivate: true } && saved is IPrivatable { IsPrivate: false } before && before.PrivateTo != Me),
        UpdateExisting = updateExisting,
    };
}

/// <summary>Names of the parent records, so history lines can say "paid ₹15,000 for Rent".</summary>
public class ItemNames
{
    readonly Dictionary<(string Kind, string Id), (string Name, string? PrivateTo)> _names = [];

    public static async Task<ItemNames> LoadAsync(AppDbContext db, ChangeSet changes)
    {
        var n = new ItemNames();
        static string? Owner(bool isPrivate, string owner) => isPrivate ? owner : null;
        foreach (var x in await db.Bills.AsNoTracking().Select(x => new { x.Id, x.Name, x.IsPrivate, x.OwnerUserId }).ToListAsync()) n._names[("bill", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in await db.Subscriptions.AsNoTracking().Select(x => new { x.Id, x.Name, x.IsPrivate, x.OwnerUserId }).ToListAsync()) n._names[("subscription", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in await db.Vehicles.AsNoTracking().Select(x => new { x.Id, x.Name, x.IsPrivate, x.OwnerUserId }).ToListAsync()) n._names[("vehicle", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in await db.SavingsGoals.AsNoTracking().Select(x => new { x.Id, x.Name, x.IsPrivate, x.OwnerUserId }).ToListAsync()) n._names[("goal", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in await db.Profiles.AsNoTracking().Select(x => new { x.Id, x.Name }).ToListAsync()) n._names[("profile", x.Id)] = (x.Name, null);
        // Records in this batch win (a bill added together with its first payment).
        foreach (var x in changes.Bills?.Upsert ?? []) n._names[("bill", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in changes.Subscriptions?.Upsert ?? []) n._names[("subscription", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in changes.Vehicles?.Upsert ?? []) n._names[("vehicle", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        foreach (var x in changes.SavingsGoals?.Upsert ?? []) n._names[("goal", x.Id)] = (x.Name, Owner(x.IsPrivate, x.OwnerUserId));
        return n;
    }

    public string Item(string kind, string id) => _names.TryGetValue((kind, id), out var v) ? v.Name : "(removed)";
    public string? PrivateToOf(string kind, string id) => _names.TryGetValue((kind, id), out var v) ? v.PrivateTo : null;
    public string? PrivateTo(OwnedItem item) => item.IsPrivate ? item.OwnerUserId : null;
    public string Profile(string id) => _names.TryGetValue(("profile", id), out var v) ? v.Name : "a removed profile";
}

/// <summary>Collects the history lines for one sync batch.</summary>
public class ActivityLog(string me, DateTimeOffset at, ItemNames names, bool detailed)
{
    public ItemNames Names { get; } = names;
    public List<ActivityEntry> Entries { get; } = [];

    public Writer<T> For<T>(string collection, Func<T, (string Label, decimal? Amount, string? PrivateTo)> describe,
        string added = "added", string updated = "updated", string deleted = "deleted") where T : IRecord =>
        new(this, collection, describe, added, updated, deleted);

    void Add(string action, string collection, string recordId, (string Label, decimal? Amount, string? PrivateTo) d)
    {
        if (!detailed) return;
        Entries.Add(new ActivityEntry { At = at, ProfileId = me, Action = action, Collection = collection, RecordId = recordId, Label = d.Label, Amount = d.Amount, PrivateTo = d.PrivateTo });
    }

    /// <summary>A big batch (a device's first upload) becomes one line instead of hundreds.</summary>
    public void Summarise(int changeCount)
    {
        if (detailed || changeCount == 0) return;
        Entries.Add(new ActivityEntry { At = at, ProfileId = me, Action = "synced", Collection = "", RecordId = "", Label = "data from a device", Amount = changeCount });
    }

    public class Writer<T>(ActivityLog log, string collection, Func<T, (string, decimal?, string?)> describe, string added, string updated, string deleted) where T : IRecord
    {
        public void Added(T r) => log.Add(added, collection, r.Id, describe(r));
        public void Updated(T r) => log.Add(updated, collection, r.Id, describe(r));
        public void Deleted(T r) => log.Add(deleted, collection, r.Id, describe(r));
    }
}
