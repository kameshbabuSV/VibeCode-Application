using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Core;

/// <summary>One instalment period of a goal or SIP. A daily SIP is grouped by week (Count &gt; 1).</summary>
public record InstalmentSlot(DateOnly Key, DateOnly DueDate, decimal Amount, int Count, DateOnly From, DateOnly To, bool Done);

/// <summary>Port of web/src/lib/sip.ts (instalmentSlots). Keep the two in step.</summary>
public static class SipSchedule
{
    public static SipFrequency FrequencyOf(SavingsGoal g) => g.Frequency ?? SipFrequency.Monthly;
    public static DateOnly Start(SavingsGoal g) => g.StartDate ?? g.CreatedOn;

    static bool IsWeekday(DateOnly d) => d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday);
    static DateOnly MondayOf(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
    static int Days(DateOnly a, DateOnly b) => b.DayNumber - a.DayNumber;

    /// <summary>The k-th instalment for weekly, fortnightly and quarterly schedules.</summary>
    static DateOnly Nth(SavingsGoal g, int k)
    {
        var s = Start(g);
        return FrequencyOf(g) switch
        {
            SipFrequency.Weekly => s.AddDays(7 * k),
            SipFrequency.Fortnightly => s.AddDays(14 * k),
            _ => Recurrence.AddMonths(s, 3 * k, s.Day),
        };
    }

    /// <summary>The current instalment, and the next one once the current is done.</summary>
    public static List<InstalmentSlot> Slots(SavingsGoal g, IEnumerable<SavingsTransaction> txs, DateOnly today)
    {
        // Top-ups are extra money, not the scheduled instalment.
        var contributions = txs.Where(t => t.GoalId == g.Id && t.Type == SavingsTransactionType.Contribution && t.Source != SavingsEntrySource.TopUp).ToList();
        var cur = SlotAt(g, contributions, today, 0);
        if (cur is null) return [];
        if (!cur.Done) return [cur];
        var next = SlotAt(g, contributions, today, 1);
        return next is not null && next.Key != cur.Key ? [cur, next] : [cur];
    }

    static InstalmentSlot? SlotAt(SavingsGoal g, List<SavingsTransaction> contributions, DateOnly at, int which)
    {
        InstalmentSlot Finish(DateOnly key, DateOnly due, DateOnly from, DateOnly to, int count)
        {
            var inside = contributions.Where(t => t.Date >= from && t.Date <= to).ToList();
            var amount = g.PlannedMonthly * count;
            var done = count > 1 ? inside.Count >= count || inside.Sum(t => t.Amount) >= amount : inside.Count > 0;
            return new(key, due, amount, count, from, to, done);
        }

        switch (FrequencyOf(g))
        {
            case SipFrequency.Monthly:
            {
                // Calendar months, as before frequencies existed, so due item ids stay the same.
                var m = new DateOnly(at.Year, at.Month, 1).AddMonths(which);
                return Finish(m, Recurrence.AddMonths(m, 0, g.ContributionDay), m, m.AddMonths(1).AddDays(-1), 1);
            }
            case SipFrequency.Daily:
            {
                var monday = MondayOf(at).AddDays(7 * which);
                if (monday.AddDays(6) < Start(g)) monday = MondayOf(Start(g));
                var days = Enumerable.Range(0, 7).Select(monday.AddDays).Where(d => d >= Start(g) && IsWeekday(d)).ToList();
                return days.Count == 0 ? null : Finish(monday, days[0], monday, monday.AddDays(6), days.Count);
            }
            default:
            {
                // Each instalment owns the days nearer to it than to its neighbours.
                var k = 0;
                while (k < 5000 && Nth(g, k + 1) <= at) k++;
                if (Nth(g, k) <= at && Days(Nth(g, k), at) >= (int)Math.Ceiling(Days(Nth(g, k), Nth(g, k + 1)) / 2.0)) k++;
                k += which;
                var d = Nth(g, k);
                var prev = k > 0 ? Nth(g, k - 1) : d.AddDays(-Days(d, Nth(g, 1)));
                var next = Nth(g, k + 1);
                var from = d.AddDays(-(Days(prev, d) / 2));
                var to = d.AddDays((int)Math.Ceiling(Days(d, next) / 2.0) - 1);
                return Finish(d, d, from, to, 1);
            }
        }
    }
}
