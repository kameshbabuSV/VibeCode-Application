using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Api.Reminders;

// What to remind people about, worked out on the server so reminders arrive while the app is closed.
// Mirrors web/src/lib/selectors.ts (dueItems / reminderItems) and web/src/lib/settle.ts (balances):
// keep them in step, so a phone notification never disagrees with the app.

/// <summary>Everything one household has that reminders are made from.</summary>
public class HouseholdData
{
    public AccountSettings Settings { get; init; } = new();
    public List<Profile> Profiles { get; init; } = [];
    public List<Bill> Bills { get; init; } = [];
    public List<BillOccurrence> Occurrences { get; init; } = [];
    public List<Payment> Payments { get; init; } = [];
    public List<Subscription> Subscriptions { get; init; } = [];
    public List<Vehicle> Vehicles { get; init; } = [];
    public List<VehicleDocument> VehicleDocuments { get; init; } = [];
    public List<MaintenanceRecord> Maintenance { get; init; } = [];
    public List<SavingsGoal> SavingsGoals { get; init; } = [];
    public List<SavingsTransaction> SavingsTransactions { get; init; } = [];
    public List<HouseholdDocument> Documents { get; init; } = [];
    public List<CustomReminder> CustomReminders { get; init; } = [];
    public List<ReminderResolution> Resolutions { get; init; } = [];
    public List<SettleEntry> SettleEntries { get; init; } = [];
}

/// <summary>Something with a date that someone should hear about.</summary>
/// <param name="Id">The app's reminder key (e.g. "bill:b_rent_2026-12-05"), so "done" and "dismissed" from the app apply.</param>
/// <param name="Name">What it is: "Electricity", "Netflix", "Car insurance".</param>
/// <param name="Verb">"due", "renews", "expires"… used as "Netflix renews tomorrow".</param>
/// <param name="PrivateTo">Set when only one profile may see it.</param>
/// <param name="At">Its own notification time, instead of the household's reminder time.</param>
public record DueThing(
    string Id, string Module, string Name, string Verb, decimal? Amount, DateOnly DueDate, string Href,
    string? ResponsibleUserId, string? PrivateTo, int[] ReminderDays, bool Done, TimeOnly? At = null);

/// <summary>A reminder that fires today. <see cref="Days"/>: days until due (negative when overdue).</summary>
public record Firing(DueThing Thing, int Days);

/// <summary>One member owing another for a while (Settle up).</summary>
public record OpenBalance(string From, string To, decimal Amount, int Days);

public static class ReminderPlanner
{
    /// <summary>Overdue items are followed up on these days late, then left alone.</summary>
    public static readonly int[] OverdueFollowUps = [1, 4, 7, 10, 13];
    /// <summary>Settle up nudges start when a balance has been open this long, then repeat weekly.</summary>
    public const int SettleAfterDays = 30;

    /// <summary>Every dated item, as the app's dueItems() builds it (done ones included, flagged).</summary>
    public static List<DueThing> Things(HouseholdData d, DateOnly today)
    {
        var list = new List<DueThing>();
        var horizon = today.AddDays(120);

        var bills = d.Bills.ToDictionary(b => b.Id);
        var paid = d.Payments.Where(p => p.OccurrenceId is not null).GroupBy(p => p.OccurrenceId!).ToDictionary(g => g.Key, g => g.Sum(p => p.Amount));
        foreach (var o in d.Occurrences)
        {
            if (!bills.TryGetValue(o.BillId, out var bill) || bill.Status == BillStatus.Archived) continue;
            if (o.DueDate > horizon || o.DueDate < today.AddDays(-60)) continue;
            var remaining = Math.Max(o.AmountDue - paid.GetValueOrDefault(o.Id), 0);
            list.Add(new($"bill:{o.Id}", "bills", bill.Name, "due", remaining > 0 ? remaining : o.AmountDue, o.DueDate, $"/bills/{bill.Id}",
                bill.ResponsibleUserId, Private(bill), bill.ReminderDaysBefore, remaining == 0,
                Time(bill.ReminderTime)));
        }

        foreach (var s in d.Subscriptions.Where(s => s.Status == SubscriptionStatus.Active))
        {
            var trial = s.TrialEndsOn is { } t && t >= today.AddDays(-30);
            list.Add(new($"sub:{s.Id}:{Iso(s.NextRenewalDate)}", "subscriptions", s.Name, trial ? "trial ends" : "renews", s.Price, s.NextRenewalDate,
                $"/subscriptions/{s.Id}", s.ResponsibleUserId, Private(s), s.ReminderDaysBefore, false, Time(s.ReminderTime)));
        }

        var vehicles = d.Vehicles.ToDictionary(v => v.Id);
        foreach (var doc in d.VehicleDocuments.Where(x => x.ExpiresOn <= horizon))
        {
            vehicles.TryGetValue(doc.VehicleId, out var v);
            list.Add(new($"doc:{doc.Id}:{Iso(doc.ExpiresOn)}", "vehicles", $"{DocLabel(doc.Type)} · {v?.Name ?? "Vehicle"}", "expires", null, doc.ExpiresOn,
                $"/vehicles?v={doc.VehicleId}", v?.ResponsibleUserId, v is null ? null : Private(v), [30, 7], false));
        }
        foreach (var v in d.Vehicles)
        {
            var latest = d.Maintenance.Where(m => m.VehicleId == v.Id && m.NextDueDate is not null).OrderBy(m => m.Date).LastOrDefault();
            if (latest?.NextDueDate is not { } next || next > horizon) continue;
            list.Add(new($"svc:{latest.Id}", "vehicles", $"{v.Name} service", "due", null, next, $"/vehicles?v={v.Id}", v.ResponsibleUserId, Private(v), [7], false));
        }

        foreach (var g in d.SavingsGoals.Where(g => g.Status == SavingsGoalStatus.Active))
        {
            var sip = g.Kind == SavingsGoalKind.Sip;
            var daily = SipSchedule.FrequencyOf(g) == SipFrequency.Daily;
            var name = sip ? $"{g.Name} SIP" : $"{g.Name} savings";
            foreach (var slot in SipSchedule.Slots(g, d.SavingsTransactions, today))
                list.Add(new($"save:{g.Id}:{Iso(slot.Key)}", "savings", daily ? $"{name} (this week)" : name, sip && g.AutoDebit == true ? "auto-debits" : "due",
                    // An auto-debit goes through by itself: once its day has passed it's done, even before the app records it.
                    slot.Amount, slot.DueDate, $"/savings?g={g.Id}", g.ResponsibleUserId, Private(g), daily ? [0] : [2],
                    slot.Done || (sip && g.AutoDebit == true && slot.DueDate < today), Time(g.ReminderTime)));
        }

        foreach (var doc in d.Documents.Where(x => x.ExpiresOn is { } e && e <= horizon))
        {
            list.Add(new($"hdoc:{doc.Id}:{Iso(doc.ExpiresOn!.Value)}", "documents", doc.Title, "expires", null, doc.ExpiresOn.Value,
                $"/documents?d={doc.Id}", doc.HolderUserId ?? doc.OwnerUserId, doc.IsPrivate ? doc.OwnerUserId : null, doc.ReminderDaysBefore, false, Time(doc.ReminderTime)));
        }

        foreach (var c in d.CustomReminders)
            list.Add(new($"custom:{c.Id}", "reminders", c.Title, "is today", null, c.Date, "/reminders", c.OwnerUserId, c.IsPrivate ? c.OwnerUserId : null, [0], false, Time(c.ReminderTime)));

        return list;
    }

    /// <summary>What fires today: a reminder day before the due date, the due date itself, or an overdue follow-up.</summary>
    public static List<Firing> FiringToday(HouseholdData d, DateOnly today)
    {
        var resolved = d.Resolutions.Select(r => r.Id).ToHashSet();
        var firing = new List<Firing>();
        foreach (var t in Things(d, today))
        {
            if (t.Done || resolved.Contains(t.Id)) continue;
            var days = t.DueDate.DayNumber - today.DayNumber;
            var fires = days >= 0
                ? days == 0 || t.ReminderDays.Contains(days)
                : OverdueFollowUps.Contains(-days) && t.Module != "reminders";
            if (fires) firing.Add(new(t, days));
        }
        return firing.OrderBy(f => f.Days < 0 ? 0 : 1).ThenBy(f => f.Thing.DueDate).ToList();
    }

    /// <summary>Overdue and due in the next week: what an email summary lists.</summary>
    public static List<Firing> Upcoming(HouseholdData d, DateOnly today, int days = 7)
    {
        var resolved = d.Resolutions.Select(r => r.Id).ToHashSet();
        return Things(d, today)
            .Where(t => !t.Done && !resolved.Contains(t.Id) && t.DueDate <= today.AddDays(days) && t.DueDate >= today.AddDays(-30))
            .Select(t => new Firing(t, t.DueDate.DayNumber - today.DayNumber))
            .OrderBy(f => f.Thing.DueDate).ToList();
    }

    /// <summary>Net balance per pair of members, as Settle up shows it; queried lines don't count.</summary>
    public static List<OpenBalance> Balances(HouseholdData d, DateOnly today)
    {
        var lines = d.SettleEntries.Where(e => e.Query is null).Select(e => (e.PaidByUserId, e.ForUserId, e.Amount, e.Date, e.CreatedAt))
            .Concat(d.Payments.Where(p => p.OnBehalfOfUserId is { } x && x != p.PaidByUserId && p.OwingQuery is null)
                .Select(p => (p.PaidByUserId, ForUserId: p.OnBehalfOfUserId!, p.Amount, Date: p.PaidOn, CreatedAt: p.RecordedAt)))
            .Where(l => l.PaidByUserId != l.ForUserId);
        var result = new List<OpenBalance>();
        foreach (var pair in lines.GroupBy(l => string.CompareOrdinal(l.PaidByUserId, l.ForUserId) < 0 ? (l.PaidByUserId, l.ForUserId) : (l.ForUserId, l.PaidByUserId)))
        {
            var (a, b) = pair.Key;
            decimal net = 0;
            DateOnly? since = null;
            foreach (var l in pair.OrderBy(l => l.Date).ThenBy(l => l.CreatedAt))
            {
                var before = net;
                net = Math.Round(net + (l.ForUserId == a ? l.Amount : -l.Amount), 2);
                if ((before == 0 && net != 0) || (Math.Sign(before) != Math.Sign(net) && net != 0)) since = l.Date;
            }
            if (net == 0 || since is null) continue;
            result.Add(new(net > 0 ? a : b, net > 0 ? b : a, Math.Abs(net), today.DayNumber - since.Value.DayNumber));
        }
        return result;
    }

    /// <summary>Settle up nudges for today: open 30+ days, then once a week.</summary>
    public static List<OpenBalance> SettleNudges(HouseholdData d, DateOnly today) =>
        Balances(d, today).Where(b => b.Days >= SettleAfterDays && (b.Days - SettleAfterDays) % 7 == 0).ToList();

    static TimeOnly? Time(string? hhmm) => TimeOnly.TryParse(hhmm, out var t) ? t : null;

    public static bool CanSee(DueThing t, string profileId) => t.PrivateTo is null || t.PrivateTo == profileId;

    static string? Private(OwnedItem item) => item.IsPrivate ? item.OwnerUserId : null;
    static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd");

    static string DocLabel(VehicleDocumentType t) => t switch
    {
        VehicleDocumentType.Insurance => "Insurance",
        VehicleDocumentType.Puc => "PUC",
        VehicleDocumentType.Registration => "Registration",
        VehicleDocumentType.Licence => "Licence",
        VehicleDocumentType.Warranty => "Warranty",
        _ => "Document",
    };
}
