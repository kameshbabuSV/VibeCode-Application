using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Tests;

/// <summary>Same cases as the web's lib/sip.ts, so the reminders and the app agree.</summary>
public class SipScheduleTests
{
    static readonly DateOnly Today = new(2026, 12, 24); // a Thursday

    static SavingsGoal Sip(SipFrequency? f, string? start) => new()
    {
        Id = "g", Name = "Fund", Kind = SavingsGoalKind.Sip, PlannedMonthly = 100, ContributionDay = 5, CreatedOn = new(2026, 11, 1),
        Frequency = f, StartDate = start is null ? null : DateOnly.Parse(start),
    };

    static SavingsTransaction Paid(string date) => new() { Id = date, GoalId = "g", Type = SavingsTransactionType.Contribution, Amount = 100, Date = DateOnly.Parse(date) };

    [Fact]
    public void A_daily_SIP_is_one_item_per_week_for_its_business_days()
    {
        var slot = Assert.Single(SipSchedule.Slots(Sip(SipFrequency.Daily, "2026-12-01"), [], Today));
        Assert.Equal(new DateOnly(2026, 12, 21), slot.DueDate);
        Assert.Equal(5, slot.Count);
        Assert.Equal(500, slot.Amount);
        Assert.False(slot.Done);

        // One entry covering the whole week counts too.
        var week = SipSchedule.Slots(Sip(SipFrequency.Daily, "2026-12-01"), [new SavingsTransaction { Id = "w", GoalId = "g", Type = SavingsTransactionType.Contribution, Amount = 500, Date = new(2026, 12, 22) }], Today);
        Assert.True(week[0].Done);
        Assert.Equal(new DateOnly(2026, 12, 28), week[1].DueDate);
    }

    [Fact]
    public void An_auto_debit_SIP_records_what_fell_due_since_it_last_recorded_and_nothing_twice()
    {
        var g = Sip(SipFrequency.Daily, "2026-12-01");
        g.AutoDebit = true;
        g.RecordedThrough = new(2026, 12, 23);
        // Thursday, Friday and Monday; the weekend is skipped.
        Assert.Equal([new(2026, 12, 24), new(2026, 12, 25), new(2026, 12, 28)], SipSchedule.AutoInstalments(g, [], new(2026, 12, 28)));
        // One entered by hand (or already recorded) isn't added again.
        Assert.Equal([new(2026, 12, 25), new DateOnly(2026, 12, 28)], SipSchedule.AutoInstalments(g, [Paid("2026-12-24")], new(2026, 12, 28)));
        g.AutoDebit = false;
        Assert.Empty(SipSchedule.AutoInstalments(g, [], new(2026, 12, 28)));
    }

    [Theory]
    [InlineData(SipFrequency.Weekly, "2026-12-07", "2026-12-21", "2026-12-18", "2026-12-24")]
    [InlineData(SipFrequency.Fortnightly, "2026-12-07", "2026-12-21", "2026-12-14", "2026-12-27")]
    [InlineData(SipFrequency.Quarterly, "2026-10-15", "2027-01-15", "2026-11-30", "2027-02-28")]
    [InlineData(SipFrequency.Quarterly, "2027-02-10", "2027-02-10", "2026-12-28", "2027-03-26")]
    public void Each_instalment_owns_the_days_nearest_to_it(SipFrequency f, string start, string due, string from, string to)
    {
        var slot = Assert.Single(SipSchedule.Slots(Sip(f, start), [], Today));
        Assert.Equal(DateOnly.Parse(due), slot.DueDate);
        Assert.Equal(DateOnly.Parse(from), slot.From);
        Assert.Equal(DateOnly.Parse(to), slot.To);
    }

    [Fact]
    public void A_weekly_instalment_paid_shows_the_next_one()
    {
        var slots = SipSchedule.Slots(Sip(SipFrequency.Weekly, "2026-12-07"), [Paid("2026-12-21")], Today);
        Assert.Equal([new DateOnly(2026, 12, 21), new DateOnly(2026, 12, 28)], slots.Select(s => s.DueDate));
    }

    [Fact]
    public void Monthly_SIPs_keep_calendar_months()
    {
        var slots = SipSchedule.Slots(Sip(null, null), [Paid("2026-12-05")], Today);
        Assert.Equal(new DateOnly(2026, 12, 1), slots[0].Key);
        Assert.True(slots[0].Done);
        Assert.Equal(new DateOnly(2027, 1, 5), slots[1].DueDate);
    }

    [Fact]
    public void A_top_up_is_not_the_instalment()
    {
        var topUp = new SavingsTransaction { Id = "x", GoalId = "g", Type = SavingsTransactionType.Contribution, Amount = 5000, Date = new(2026, 12, 21), Source = SavingsEntrySource.TopUp };
        var slot = Assert.Single(SipSchedule.Slots(Sip(SipFrequency.Weekly, "2026-12-07"), [topUp], Today));
        Assert.False(slot.Done);
    }
}
