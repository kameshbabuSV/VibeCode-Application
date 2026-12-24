using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Core.Entities;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LifeMaintenance.Tests;

/// <summary>A clock the test moves by hand.</summary>
public class TestClock : TimeProvider
{
    public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;
    public override DateTimeOffset GetUtcNow() => Now;
}

public class FakePush : IPushSender
{
    public ConcurrentBag<(string Endpoint, PushMessage Message)> Sent { get; } = [];
    public bool Configured => true;
    public Task<PushOutcome> SendAsync(PushDevice device, PushMessage message, CancellationToken ct)
    {
        Sent.Add((device.Endpoint, message));
        return Task.FromResult(PushOutcome.Sent);
    }
}

public class FakeEmail : IEmailSender
{
    public ConcurrentBag<(string To, EmailMessage Message)> Sent { get; } = [];
    public bool Configured => true;
    public Task SendAsync(string to, EmailMessage message, CancellationToken ct)
    {
        Sent.Add((to, message));
        return Task.CompletedTask;
    }
}

public class ReminderFactory : ApiFactory
{
    public TestClock Clock { get; } = new();
    public FakePush Push { get; } = new();
    public FakeEmail Email { get; } = new();
    public const string JobKey = "test-job-key";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(s =>
        {
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(Clock);
            s.RemoveAll<IPushSender>();
            s.AddSingleton<IPushSender>(Push);
            s.RemoveAll<IEmailSender>();
            s.AddSingleton<IEmailSender>(Email);
            s.RemoveAll<ReminderOptions>();
            s.AddSingleton(new ReminderOptions { JobKey = JobKey, AppUrl = "https://app.example", CheckEveryMinutes = 0 });
        });
    }
}

/// <summary>Reminders: when they go out, who hears about what, and that nothing is sent twice.</summary>
public class ReminderTests : IClassFixture<ReminderFactory>
{
    readonly ReminderFactory _api;
    public ReminderTests(ReminderFactory api) => _api = api;

    // Monday 4 January 2027. India is UTC+5:30, so 03:35 UTC is 09:05 there.
    static readonly DateTimeOffset MondayMorning = new(2027, 1, 4, 3, 35, 0, TimeSpan.Zero);

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", new StringContent(json, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    /// <summary>Registers a device and returns its address (each test's devices are told apart by it).</summary>
    static async Task<string> Device(HttpClient c)
    {
        var endpoint = $"https://push.example/{Guid.NewGuid()}";
        var res = await c.PostAsJsonAsync("/api/push/devices", new { endpoint, keys = new { p256dh = "key", auth = "auth" } });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        return endpoint;
    }

    List<PushMessage> To(string endpoint) => _api.Push.Sent.Where(s => s.Endpoint == endpoint).Select(s => s.Message).ToList();

    async Task<ReminderRun> Run()
    {
        var c = _api.CreateClient();
        c.DefaultRequestHeaders.Add("X-Job-Key", ReminderFactory.JobKey);
        var res = await c.PostAsync("/api/jobs/reminders", null);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<ReminderRun>())!;
    }

    static string Bill(string id, string name, string responsible, bool isPrivate = false, string? time = null) => $$"""
        { "id": "{{id}}", "name": "{{name}}", "category": "utilities", "amountType": "fixed", "amount": 2140, "reminderTime": {{(time is null ? "null" : $"\"{time}\"")}},
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [1], "priority": "normal", "status": "active",
          "createdOn": "2026-12-01", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "{{responsible}}", "isPrivate": {{(isPrivate ? "true" : "false")}} }
        """;

    static string Occurrence(string billId) =>
        $$"""{ "id": "{{billId}}_2027-01-05", "billId": "{{billId}}", "dueDate": "2027-01-05", "amountDue": 2140, "estimated": false, "isException": false }""";

    [Fact]
    public async Task Everyone_hears_about_a_shared_bill_after_their_reminder_time_once_with_their_own_wording()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, $$"""
        { "bills": { "upsert": [ {{Bill("b_power", "Electricity", "u_l")}}, {{Bill("b_secret", "Gift card", "u_k", isPrivate: true)}} ] },
          "occurrences": { "upsert": [ {{Occurrence("b_power")}}, {{Occurrence("b_secret")}} ] } }
        """);
        var kameshPhone = await Device(admin);
        var lekhaaPhone = await Device(member);

        // 08:30 in India: too early for the 09:00 default.
        _api.Clock.Now = MondayMorning.AddMinutes(-35);
        await Run();
        Assert.Empty(To(kameshPhone));

        _api.Clock.Now = MondayMorning;
        await Run();
        var kamesh = Assert.Single(To(kameshPhone));
        var lekhaa = Assert.Single(To(lekhaaPhone));

        // Kamesh sees both bills (one is his private one); Lekhaa only the shared bill, told it's hers.
        Assert.Equal("2 reminders for today", kamesh.Title);
        Assert.Contains("Electricity ₹2,140 due tomorrow · Lekhaa", kamesh.Body);
        Assert.Contains("Gift card ₹2,140 due tomorrow · you", kamesh.Body);
        Assert.Equal("Electricity ₹2,140 due tomorrow", lekhaa.Title);
        Assert.Equal("You're responsible for this.", lekhaa.Body);
        Assert.Equal("/bills/b_power", lekhaa.Url);

        // Running again the same day sends nothing new.
        _api.Clock.Now = MondayMorning.AddMinutes(15);
        await Run();
        Assert.Single(To(kameshPhone));
        Assert.Single(To(lekhaaPhone));
    }

    [Fact]
    public async Task People_can_choose_a_later_time_and_hide_amounts()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        await Sync(admin, $$"""
        { "users": { "upsert": [ { "id": "u_k", "name": "Kamesh", "email": "", "color": "bg-sky-600", "reminderTime": "18:30", "hideNotificationAmounts": true } ] },
          "bills": { "upsert": [ {{Bill("b_net", "Internet", "u_k")}} ] }, "occurrences": { "upsert": [ {{Occurrence("b_net")}} ] } }
        """);
        var phone = await Device(admin);

        _api.Clock.Now = MondayMorning.AddHours(2);
        await Run();
        Assert.Empty(To(phone));

        _api.Clock.Now = new DateTimeOffset(2027, 1, 4, 13, 5, 0, TimeSpan.Zero); // 18:35 in India
        await Run();
        var message = Assert.Single(To(phone));
        Assert.Equal("Internet due tomorrow", message.Title);
        Assert.Equal("You're responsible for this.", message.Body);
    }

    [Fact]
    public async Task Weekly_and_daily_SIPs_remind_on_their_own_schedule()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        static string Goal(string id, string name, string frequency, string start) => $$"""
            { "id": "{{id}}", "name": "{{name}}", "kind": "sip", "targetAmount": 0, "plannedMonthly": 1000, "contributionDay": 5, "status": "active",
              "createdOn": "2026-11-01", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k", "isPrivate": false,
              "autoDebit": true, "frequency": "{{frequency}}", "startDate": "{{start}}" }
            """;
        // Weekly on Wednesdays (next one 6 Jan, two days after Monday 4 Jan); daily from 1 Dec (a week of 5 instalments).
        await Sync(admin, $$"""{ "savingsGoals": { "upsert": [ {{Goal("g_week", "Index", "weekly", "2026-12-30")}}, {{Goal("g_day", "Liquid", "daily", "2026-12-01")}} ] } }""");
        var data = await admin.GetStringAsync("/api/data");
        Assert.Contains("\"frequency\":\"weekly\"", data);
        Assert.Contains("\"startDate\":\"2026-12-30\"", data);
        var phone = await Device(admin);

        _api.Clock.Now = MondayMorning;
        await Run();
        var message = Assert.Single(To(phone));
        Assert.Equal("2 reminders for today", message.Title);
        Assert.Contains("Index SIP ₹1,000 auto-debits in 2 days", message.Body);
        Assert.Contains("Liquid SIP (this week) ₹5,000 auto-debits today", message.Body);
    }

    [Fact]
    public async Task A_passed_auto_debit_is_not_chased_as_overdue_and_entries_keep_their_source()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        // Monthly on the 3rd: one day overdue on Monday 4 Jan (a follow-up day), nothing recorded yet.
        await Sync(admin, """
        { "savingsGoals": { "upsert": [ { "id": "g_auto", "name": "Index", "kind": "sip", "targetAmount": 0, "plannedMonthly": 1000, "contributionDay": 3,
            "status": "active", "createdOn": "2026-11-01", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k", "isPrivate": false,
            "autoDebit": true, "recordedThrough": "2026-12-31" } ] },
          "savingsTransactions": { "upsert": [ { "id": "t_top", "goalId": "g_auto", "type": "contribution", "amount": 3000, "date": "2026-12-20", "byUserId": "u_k", "source": "top-up" } ] } }
        """);
        var data = await admin.GetStringAsync("/api/data");
        Assert.Contains("\"source\":\"top-up\"", data);
        Assert.Contains("\"recordedThrough\":\"2026-12-31\"", data);
        var phone = await Device(admin);

        _api.Clock.Now = MondayMorning;
        await Run();
        Assert.Empty(To(phone));
    }

    [Fact]
    public async Task A_bill_with_its_own_time_notifies_then_and_the_rest_wait_for_the_usual_time()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        await Sync(admin, $$"""
        { "bills": { "upsert": [ {{Bill("b_rent", "Rent", "u_k", time: "07:00")}}, {{Bill("b_gas", "Gas", "u_k")}} ] },
          "occurrences": { "upsert": [ {{Occurrence("b_rent")}}, {{Occurrence("b_gas")}} ] } }
        """);
        Assert.Contains("\"reminderTime\":\"07:00\"", await admin.GetStringAsync("/api/data"));
        var phone = await Device(admin);

        _api.Clock.Now = MondayMorning.AddHours(-2); // 07:05 in India
        await Run();
        var early = Assert.Single(To(phone));
        Assert.Equal("Rent ₹2,140 due tomorrow", early.Title);
        Assert.EndsWith("-0700", early.Tag);

        _api.Clock.Now = MondayMorning; // 09:05: the usual time, for the other bill only
        await Run();
        Assert.Equal(2, To(phone).Count);
        Assert.Contains(To(phone), m => m.Title == "Gas ₹2,140 due tomorrow");

        _api.Clock.Now = MondayMorning.AddMinutes(30);
        await Run();
        Assert.Equal(2, To(phone).Count);
    }

    [Fact]
    public async Task The_weekly_email_goes_to_the_admin_on_Mondays_and_lists_what_is_due()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        await Sync(admin, $$"""
        { "bills": { "upsert": [ {{Bill("b_water", "Water", "u_k")}} ] }, "occurrences": { "upsert": [ {{Occurrence("b_water")}} ] } }
        """);
        _api.Clock.Now = MondayMorning;
        await Run();
        var email = Assert.Single(_api.Email.Sent, e => e.To == $"{user}@example.com").Message;
        Assert.Equal("1 due this week · KleanAspect", email.Subject);
        Assert.Contains("Water ₹2,140 due tomorrow", email.Text);
        Assert.Contains("https://app.example/bills/b_water", email.Html);
    }

    [Fact]
    public async Task Only_the_scheduler_with_the_key_can_run_the_job()
    {
        var res = await _api.CreateClient().PostAsync("/api/jobs/reminders", null);
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        var wrong = _api.CreateClient();
        wrong.DefaultRequestHeaders.Add("X-Job-Key", "guess");
        Assert.Equal(HttpStatusCode.Unauthorized, (await wrong.PostAsync("/api/jobs/reminders", null)).StatusCode);
    }
}
