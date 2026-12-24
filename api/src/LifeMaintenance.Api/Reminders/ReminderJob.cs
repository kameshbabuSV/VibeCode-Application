using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Reminders;

public record ReminderRun(int Households, int Pushes, int Emails);

/// <summary>
/// Sends the day's reminders. The API's own timer runs it every 5 minutes (and a scheduler can call it too); each person gets their phone
/// reminders and email once a day, after their reminder time in the household's time zone.
/// What was sent is logged, so running it again (or twice at once) never repeats a reminder.
/// </summary>
public class ReminderJob(IServiceScopeFactory scopes, TimeProvider time, IPushSender push, IEmailSender email, ReminderOptions options, ILogger<ReminderJob> log)
{
    public static readonly TimeOnly DefaultTime = new(9, 0);

    // The in-app timer and the scheduler endpoint can fire together; one run at a time keeps a reminder from going twice.
    readonly SemaphoreSlim _one = new(1, 1);

    public async Task<ReminderRun> RunAsync(CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        try { return await RunAllAsync(ct); }
        finally { _one.Release(); }
    }

    async Task<ReminderRun> RunAllAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow();
        List<(Guid Id, string Email)> accounts;
        using (var scope = scopes.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            accounts = (await db.Accounts.AsNoTracking().Where(a => a.Configured).Select(a => new { a.Id, a.Email }).ToListAsync(ct))
                .Select(a => (a.Id, a.Email)).ToList();
        }
        int pushes = 0, emails = 0;
        foreach (var (id, accountEmail) in accounts)
        {
            try
            {
                var (p, e) = await RunHouseholdAsync(id, accountEmail, now, ct);
                pushes += p;
                emails += e;
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Reminders for account {Account} failed", id);
            }
        }
        return new(accounts.Count, pushes, emails);
    }

    public static TimeOnly HouseholdTime(AccountSettings s) => TimeOnly.TryParse(s.ReminderTime, out var t) ? t : DefaultTime;

    /// <summary>The reminder log's "profile" for what went to the household's phones.</summary>
    public const string Household = "*";

    public static TimeZoneInfo Zone(string? id)
    {
        try { return string.IsNullOrEmpty(id) ? TimeZoneInfo.Utc : TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch (Exception) { return TimeZoneInfo.Utc; }
    }

    async Task<(int Pushes, int Emails)> RunHouseholdAsync(Guid accountId, string accountEmail, DateTimeOffset now, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        // Act as this household, so every query sees only its rows.
        scope.ServiceProvider.GetRequiredService<CurrentAccount>().AccountId = accountId;
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var settings = await db.Settings.AsNoTracking().FirstOrDefaultAsync(ct) ?? new AccountSettings();
        var local = TimeZoneInfo.ConvertTime(now, Zone(settings.Timezone));
        var today = DateOnly.FromDateTime(local.DateTime);
        var clock = TimeOnly.FromDateTime(local.DateTime);

        await RecordAutoDebitsAsync(db, accountId, today, ct);

        var profiles = await db.Profiles.AsNoTracking().ToListAsync(ct);
        // One time for the household: phones get the day's reminders then, and emails go then too.
        var householdTime = HouseholdTime(settings);
        var due = clock >= householdTime ? profiles : [];

        var runKey = $"run:{today:yyyy-MM-dd}";
        var digestKey = $"digest:{today:yyyy-MM-dd}";
        var done = (await db.ReminderLogs.Where(l => l.Key.StartsWith(runKey) || l.Key == digestKey).Select(l => new { l.ProfileId, l.Key }).ToListAsync(ct))
            .Select(l => (l.ProfileId, l.Key)).ToHashSet();
        var devices = await db.PushDevices.ToListAsync(ct);

        var wantPush = push.Configured && devices.Count > 0;
        var wantEmail = email.Configured && due.Any(p => !done.Contains((p.Id, digestKey)) && DigestDue(p, settings, today) is not null);
        if (!wantPush && !wantEmail) return (0, 0);

        var data = await LoadAsync(db, settings, profiles, ct);
        var firing = ReminderPlanner.FiringToday(data, today);
        var nudges = ReminderPlanner.SettleNudges(data, today);
        int pushes = 0, emails = 0;

        if (wantPush)
        {
            // Every phone of the household gets every shared item once: one notification at the household time
            // (with Settle up nudges), and one for each bill time that differs. Private items never go to phones.
            var text = new ReminderText(data, null, options.AppUrl);
            var slots = firing.Where(f => f.Thing.PrivateTo is null).GroupBy(f => f.Thing.At ?? householdTime).ToDictionary(g => g.Key, g => g.ToList());
            if (!slots.ContainsKey(householdTime)) slots[householdTime] = [];
            foreach (var (at, items) in slots.OrderBy(x => x.Key))
            {
                var main = at == householdTime;
                var key = main ? runKey : $"{runKey}@{at:HH:mm}";
                if (clock < at || done.Contains((Household, key))) continue;
                var withAmounts = text.Push(items, main ? nudges : [], amounts: true, today, main ? null : at);
                var withoutAmounts = text.Push(items, main ? nudges : [], amounts: false, today, main ? null : at);
                if (withAmounts is not null && withoutAmounts is not null)
                {
                    foreach (var device in devices.ToList())
                    {
                        var outcome = await push.SendAsync(device, device.HideAmounts ? withoutAmounts : withAmounts, ct);
                        if (outcome == PushOutcome.Sent) pushes++;
                        else if (outcome == PushOutcome.Gone)
                        {
                            db.PushDevices.Remove(device);
                            devices.Remove(device);
                        }
                    }
                }
                db.ReminderLogs.Add(new ReminderLog { ProfileId = Household, Key = key, At = now });
            }
        }

        foreach (var person in due)
        {
            var text = new ReminderText(data, person.Id, options.AppUrl);

            if (email.Configured && !done.Contains((person.Id, digestKey)) && DigestDue(person, settings, today) is { } kind)
            {
                var to = !string.IsNullOrWhiteSpace(person.Email) ? person.Email.Trim() : person.Role == ProfileRole.Admin ? accountEmail : null;
                if (to is not null)
                {
                    var weekly = kind == EmailDigest.Weekly;
                    var message = text.Digest(person.Name.Split(' ')[0],
                        ReminderPlanner.Upcoming(data, today, weekly ? 7 : 3).Where(f => ReminderPlanner.CanSee(f.Thing, person.Id)).ToList(),
                        ReminderPlanner.Balances(data, today).Where(b => (b.From == person.Id || b.To == person.Id) && b.Days >= 7).ToList(),
                        weekly);
                    if (message is not null)
                    {
                        try
                        {
                            await email.SendAsync(to, message, ct);
                            emails++;
                        }
                        catch (Exception e)
                        {
                            log.LogWarning(e, "Reminder email for a profile in account {Account} failed", accountId);
                            continue; // not logged: the next run tries again
                        }
                    }
                }
                db.ReminderLogs.Add(new ReminderLog { ProfileId = person.Id, Key = digestKey, At = now });
            }
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Another run logged the same day at the same moment; it has sent them.
        }
        if (db.Database.IsRelational())
        {
            var cutoff = now.AddDays(-60);
            await db.ReminderLogs.Where(l => l.At < cutoff).ExecuteDeleteAsync(ct);
        }
        return (pushes, emails);
    }

    /// <summary>
    /// Auto-debit SIPs record their instalments here as well as in the app, so they're kept even when nobody opens it.
    /// The entries' ids are fixed per date, so the app recording the same day writes the same rows.
    /// </summary>
    async Task RecordAutoDebitsAsync(AppDbContext db, Guid accountId, DateOnly today, CancellationToken ct)
    {
        try
        {
            var goals = await db.SavingsGoals
                .Where(g => g.Kind == SavingsGoalKind.Sip && g.AutoDebit == true && g.Status == SavingsGoalStatus.Active).ToListAsync(ct);
            if (goals.Count == 0) return;
            var goalIds = goals.Select(g => g.Id).ToList();
            var txs = await db.SavingsTransactions.AsNoTracking().Where(t => goalIds.Contains(t.GoalId)).ToListAsync(ct);
            var added = 0;
            foreach (var g in goals)
            {
                var dates = SipSchedule.AutoInstalments(g, txs, today);
                if (dates.Count == 0) continue;
                foreach (var d in dates)
                    db.SavingsTransactions.Add(new SavingsTransaction
                    {
                        Id = SipSchedule.AutoInstalmentId(g.Id, d), GoalId = g.Id, Type = SavingsTransactionType.Contribution,
                        Amount = g.PlannedMonthly, Date = d, ByUserId = g.ResponsibleUserId, Source = SavingsEntrySource.Auto,
                    });
                g.RecordedThrough = today;
                added += dates.Count;
            }
            if (added == 0) return;
            await db.SaveChangesAsync(ct);
            log.LogInformation("Recorded {Count} auto-debit SIP instalments for account {Account}", added, accountId);
        }
        catch (DbUpdateException ex)
        {
            // The app recorded the same instalments at the same moment: they're there either way.
            log.LogInformation(ex, "Auto-debit SIPs for account {Account} were recorded elsewhere", accountId);
            db.ChangeTracker.Clear();
        }
    }

    /// <summary>Daily or weekly (Mondays) email for this person today, or null.</summary>
    public static EmailDigest? DigestDue(Profile p, AccountSettings s, DateOnly today)
    {
        var kind = p.EmailDigest ?? (s.Channels.Email ? s.EmailDigest : EmailDigest.Off);
        return kind switch
        {
            EmailDigest.Daily => kind,
            EmailDigest.Weekly when today.DayOfWeek == DayOfWeek.Monday => kind,
            _ => null,
        };
    }

    static async Task<HouseholdData> LoadAsync(AppDbContext db, AccountSettings settings, List<Profile> profiles, CancellationToken ct) => new()
    {
        Settings = settings,
        Profiles = profiles,
        Bills = await db.Bills.AsNoTracking().ToListAsync(ct),
        Occurrences = await db.BillOccurrences.AsNoTracking().ToListAsync(ct),
        Payments = await db.Payments.AsNoTracking().ToListAsync(ct),
        Subscriptions = await db.Subscriptions.AsNoTracking().ToListAsync(ct),
        Vehicles = await db.Vehicles.AsNoTracking().ToListAsync(ct),
        VehicleDocuments = await db.VehicleDocuments.AsNoTracking().ToListAsync(ct),
        Maintenance = await db.Maintenance.AsNoTracking().ToListAsync(ct),
        SavingsGoals = await db.SavingsGoals.AsNoTracking().ToListAsync(ct),
        SavingsTransactions = await db.SavingsTransactions.AsNoTracking().ToListAsync(ct),
        Documents = await db.Documents.AsNoTracking().ToListAsync(ct),
        CustomReminders = await db.CustomReminders.AsNoTracking().ToListAsync(ct),
        Resolutions = await db.ReminderResolutions.AsNoTracking().ToListAsync(ct),
        SettleEntries = await db.SettleEntries.AsNoTracking().ToListAsync(ct),
    };
}
