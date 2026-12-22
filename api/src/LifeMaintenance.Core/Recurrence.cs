using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Core;

/// <summary>Port of web/src/lib/recurrence.ts. Keep the two in step.</summary>
public static class Recurrence
{
    static int MonthsPerStep(Frequency f) => f switch
    {
        Frequency.Monthly => 1,
        Frequency.Quarterly => 3,
        Frequency.HalfYearly => 6,
        Frequency.Yearly => 12,
        _ => 1,
    };

    /// <summary>Adds months, keeping the anchor day-of-month (clamped to the month's length), so the 31st doesn't drift to the 28th.</summary>
    public static DateOnly AddMonths(DateOnly date, int months, int? anchorDay = null)
    {
        var day = anchorDay ?? date.Day;
        var first = new DateOnly(date.Year, date.Month, 1).AddMonths(months);
        return new DateOnly(first.Year, first.Month, Math.Min(day, DateTime.DaysInMonth(first.Year, first.Month)));
    }

    /// <summary>The k-th due date of a rule (k = 0 is the start date).</summary>
    public static DateOnly NthDate(Frequency frequency, DateOnly start, int? intervalDays, int k) => frequency switch
    {
        Frequency.OneTime => start,
        Frequency.Weekly => start.AddDays(7 * k),
        Frequency.Custom => start.AddDays((intervalDays ?? 30) * k),
        _ => AddMonths(start, MonthsPerStep(frequency) * k, start.Day),
    };

    /// <summary>Every due date of the rule within [from, to].</summary>
    public static List<DateOnly> DatesBetween(Frequency frequency, DateOnly start, int? intervalDays, DateOnly? end, DateOnly from, DateOnly to)
    {
        var result = new List<DateOnly>();
        if (frequency == Frequency.OneTime)
        {
            if (start >= from && start <= to) result.Add(start);
            return result;
        }
        for (var k = 0; k < 2000; k++)
        {
            var d = NthDate(frequency, start, intervalDays, k);
            if (d > to || (end.HasValue && d > end.Value)) break;
            if (d >= from) result.Add(d);
        }
        return result;
    }

    public static List<DateOnly> DatesBetween(Bill bill, DateOnly from, DateOnly to) =>
        DatesBetween(bill.Recurrence.Frequency, bill.Recurrence.StartDate, bill.Recurrence.IntervalDays, bill.Recurrence.EndDate, from, to);

    public static DateOnly NextRenewal(DateOnly date, BillingCycle cycle) => AddMonths(date, cycle switch
    {
        BillingCycle.Monthly => 1,
        BillingCycle.Quarterly => 3,
        BillingCycle.HalfYearly => 6,
        _ => 12,
    });
}
