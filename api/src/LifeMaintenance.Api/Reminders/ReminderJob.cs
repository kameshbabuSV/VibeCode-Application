using LifeMaintenance.Api.Auth;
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

    public static TimeOnly ReminderTime(Profile p) => TimeOnly.TryParse(p.ReminderTime, out var t) ? t : DefaultTime;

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

        var profiles = await db.Profiles.AsNoTracking().ToListAsync(ct);
        // Emails go at each person's own time; a bill with its own time can notify earlier, so pushes look at everyone.
        var due = profiles.Where(p => clock >= ReminderTime(p)).ToList();

        var runKey = $"run:{today:yyyy-MM-dd}";
        var digestKey = $"digest:{today:yyyy-MM-dd}";
        var done = (await db.ReminderLogs.Where(l => l.Key.StartsWith(runKey) || l.Key == digestKey).Select(l => new { l.ProfileId, l.Key }).ToListAsync(ct))
            .Select(l => (l.ProfileId, l.Key)).ToHashSet();
        var devices = await db.PushDevices.ToListAsync(ct);

        // Devices of removed profiles are forgotten.
        var ids = profiles.Select(p => p.Id).ToHashSet();
        db.PushDevices.RemoveRange(devices.Where(d => !ids.Contains(d.ProfileId)));

        var wantPush = push.Configured && devices.Any(d => ids.Contains(d.ProfileId));
        var wantEmail = email.Configured && due.Any(p => !done.Contains((p.Id, digestKey)) && DigestDue(p, settings, today) is not null);
        if (!wantPush && !wantEmail)
        {
            await db.SaveChangesAsync(ct);
            return (0, 0);
        }

        var data = await LoadAsync(db, settings, profiles, ct);
        var firing = ReminderPlanner.FiringToday(data, today);
        var nudges = ReminderPlanner.SettleNudges(data, today);
        int pushes = 0, emails = 0;

        foreach (var person in profiles)
        {
            var text = new ReminderText(data, person.Id, options.AppUrl);
            var mine = devices.Where(d => d.ProfileId == person.Id).ToList();
            if (push.Configured && mine.Count > 0)
            {
                // One notification per time: the person's own (with Settle up nudges), and one for each bill time that differs.
                var own = ReminderTime(person);
                var slots = firing.Where(f => ReminderPlanner.CanSee(f.Thing, person.Id)).GroupBy(f => f.Thing.At ?? own)
                    .ToDictionary(g => g.Key, g => g.ToList());
                if (!slots.ContainsKey(own)) slots[own] = [];
                foreach (var (at, items) in slots.OrderBy(x => x.Key))
                {
                    var isOwn = at == own;
                    var key = isOwn ? runKey : $"{runKey}@{at:HH:mm}";
                    if (clock < at || done.Contains((person.Id, key))) continue;
                    var message = text.Push(items, isOwn ? nudges.Where(b => b.From == person.Id || b.To == person.Id).ToList() : [],
                        amounts: !person.HideNotificationAmounts, today, isOwn ? null : at);
                    if (message is not null)
                    {
                        foreach (var device in mine.ToList())
                        {
                            var outcome = await push.SendAsync(device, message, ct);
                            if (outcome == PushOutcome.Sent) pushes++;
                            else if (outcome == PushOutcome.Gone)
                            {
                                db.PushDevices.Remove(device);
                                mine.Remove(device);
                            }
                        }
                    }
                    db.ReminderLogs.Add(new ReminderLog { ProfileId = person.Id, Key = key, At = now });
                }
            }

            if (!due.Contains(person)) continue;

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
