using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

public class RecurrenceTests
{
    static DateOnly D(string s) => DateOnly.Parse(s);

    [Fact]
    public void Monthly_keeps_the_31st_anchor_instead_of_drifting()
    {
        var dates = Recurrence.DatesBetween(Frequency.Monthly, D("2026-01-31"), null, null, D("2026-01-01"), D("2026-05-31"));
        Assert.Equal([D("2026-01-31"), D("2026-02-28"), D("2026-03-31"), D("2026-04-30"), D("2026-05-31")], dates);
    }

    [Fact]
    public void Quarterly_weekly_and_custom_steps()
    {
        Assert.Equal(D("2026-04-15"), Recurrence.NthDate(Frequency.Quarterly, D("2026-01-15"), null, 1));
        Assert.Equal(D("2026-01-15"), Recurrence.NthDate(Frequency.Weekly, D("2026-01-01"), null, 2));
        Assert.Equal(D("2026-01-11"), Recurrence.NthDate(Frequency.Custom, D("2026-01-01"), 10, 1));
    }

    [Fact]
    public void End_date_and_one_time_rules()
    {
        Assert.Equal(2, Recurrence.DatesBetween(Frequency.Monthly, D("2026-01-05"), null, D("2026-02-10"), D("2026-01-01"), D("2026-12-31")).Count);
        Assert.Empty(Recurrence.DatesBetween(Frequency.OneTime, D("2026-01-05"), null, null, D("2026-02-01"), D("2026-12-31")));
    }

    [Fact]
    public void Sync_keeps_paid_and_past_occurrences_and_regenerates_the_rest()
    {
        var today = D("2026-03-10");
        var bill = new Bill { Frequency = Frequency.Monthly, StartDate = D("2026-01-05"), Amount = 500, AmountType = AmountType.Fixed };
        var past = new BillOccurrence { BillId = bill.Id, DueDate = D("2026-03-05"), AmountDue = 400 };
        var paidFuture = new BillOccurrence { BillId = bill.Id, DueDate = D("2026-04-05"), AmountDue = 400 };
        var openFuture = new BillOccurrence { BillId = bill.Id, DueDate = D("2026-05-05"), AmountDue = 400 };

        var (add, remove) = OccurrenceSync.Sync(bill, [past, paidFuture, openFuture], new HashSet<Guid> { paidFuture.Id }, today, isNew: false);

        Assert.Empty(remove);                      // the open May row is reused, not deleted
        Assert.Equal(500, openFuture.AmountDue);   // ...and picks up the new amount
        Assert.Equal(400, paidFuture.AmountDue);   // paid rows are never touched
        Assert.DoesNotContain(add, o => o.DueDate == D("2026-04-05") || o.DueDate == D("2026-05-05"));
        Assert.Contains(add, o => o.DueDate == D("2026-06-05"));
        Assert.All(add, o => Assert.True(o.DueDate >= today && o.DueDate <= today.AddDays(OccurrenceSync.FutureDays)));
    }

    [Fact]
    public void Paused_bill_drops_open_future_occurrences()
    {
        var bill = new Bill { Frequency = Frequency.Monthly, StartDate = D("2026-01-05"), Amount = 500, Status = BillStatus.Paused };
        var open = new BillOccurrence { BillId = bill.Id, DueDate = D("2026-05-05") };
        var (add, remove) = OccurrenceSync.Sync(bill, [open], new HashSet<Guid>(), D("2026-03-10"), isNew: false);
        Assert.Empty(add);
        Assert.Equal([open], remove);
    }

    [Theory]
    [InlineData(Frequency.HalfYearly, "half-yearly")]
    [InlineData(Frequency.OneTime, "one-time")]
    public void Enums_use_the_web_app_spelling(Frequency f, string text)
    {
        Assert.Equal(text, EnumText.Format(f));
        Assert.Equal(f, EnumText.Parse<Frequency>(text));
        Assert.Equal("credit-card", EnumText.Format(BillCategory.CreditCard));
        Assert.Equal("INR", EnumText.Format(CurrencyCode.INR));
    }
}
