using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using LifeMaintenance.Infrastructure;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LifeMaintenance.Tests;

/// <summary>Runs the real API against an in-memory database, with a stand-in for Supabase sign-in.</summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    readonly string _db = Guid.NewGuid().ToString();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("Reminders:CheckEveryMinutes", "0"); // tests run the job themselves
        builder.UseSetting("RateLimits:Enabled", "false"); // RateLimitTests turns them on
        builder.ConfigureTestServices(services =>
        {
            services.ConfigureDbContext<AppDbContext>(o => o.UseInMemoryDatabase(_db));
            services.AddAuthentication(o =>
            {
                o.DefaultAuthenticateScheme = TestAuth.Scheme;
                o.DefaultChallengeScheme = TestAuth.Scheme;
            }).AddScheme<AuthenticationSchemeOptions, TestAuth>(TestAuth.Scheme, _ => { });
        });
    }

    /// <summary>A client signed in as the given Supabase user (no profile opened yet).</summary>
    public HttpClient As(Guid user, bool justEnteredPassword = false)
    {
        var c = CreateClient();
        c.DefaultRequestHeaders.Add(TestAuth.Header, user.ToString());
        if (justEnteredPassword) c.DefaultRequestHeaders.Add(TestAuth.PasswordHeader, "1");
        return c;
    }

    /// <summary>Creates a profile with a PIN on the login and returns a client that has it open.</summary>
    public async Task<HttpClient> NewProfile(Guid user, string id, string name, string pin = "1234")
    {
        var c = As(user);
        var res = await c.PostAsJsonAsync("/api/profiles", new { id, name, pin, color = "bg-sky-600" });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var token = JsonNode.Parse(await res.Content.ReadAsStringAsync())!["token"]!.GetValue<string>();
        c.DefaultRequestHeaders.Add("X-Profile-Token", token);
        return c;
    }

    /// <summary>A fresh login whose first profile (the admin, id "u_k") is open.</summary>
    public Task<HttpClient> Owner(Guid? user = null) => NewProfile(user ?? Guid.NewGuid(), "u_k", "Kamesh");
}

/// <summary>Treats the X-Test-User header as a verified Supabase token for that user id.</summary>
public class TestAuth(IOptionsMonitor<AuthenticationSchemeOptions> o, ILoggerFactory l, UrlEncoder e) : AuthenticationHandler<AuthenticationSchemeOptions>(o, l, e)
{
    public const string Scheme = "Test";
    public const string Header = "X-Test-User";
    /// <summary>Adds Supabase's "signed in with the password just now" claim.</summary>
    public const string PasswordHeader = "X-Test-Password-Now";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(Header, out var user)) return Task.FromResult(AuthenticateResult.NoResult());
        var claims = new List<Claim> { new("sub", user!), new("email", $"{user}@example.com") };
        if (Request.Headers.ContainsKey(PasswordHeader))
            claims.Add(new Claim("amr", $$"""[{"method":"password","timestamp":{{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}}}]""", "JSON"));
        var identity = new ClaimsIdentity(claims, Scheme);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme)));
    }
}

public class SyncTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public SyncTests(ApiFactory api) => _api = api;

    static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    static async Task<JsonObject> Data(HttpClient c)
    {
        var res = await c.GetAsync("/api/data");
        res.EnsureSuccessStatusCode();
        return JsonNode.Parse(await res.Content.ReadAsStringAsync())!.AsObject();
    }

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", Body(json));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    static JsonNode One(JsonObject data, string collection, string id) =>
        data[collection]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;

    // A first upload from a device, in the web app's own JSON shape, touching every module.
    public const string FullUploadJson = FullUpload;

    const string FullUpload = """
    {
      "account": { "configured": true, "configuredOn": "2026-12-20" },
      "settings": { "importantThreshold": 2500, "importantWindowDays": 30, "timelineDays": 14, "defaultReminderDays": [3, 0],
                    "channels": { "inApp": true, "email": false }, "emailDigest": "weekly", "timezone": "Asia/Kolkata", "currency": "INR", "dashboardScope": "mine" },
      "household": { "id": "h_1", "name": "Home", "contributionModel": "assigned",
                     "members": [ { "userId": "u_k", "role": "owner", "status": "active", "joinedOn": "2026-12-20" }, { "userId": "u_l", "role": "member", "status": "active" } ] },
      "users": { "upsert": [ { "id": "u_k", "name": "Kamesh", "email": "k@example.com", "color": "bg-sky-600", "avatar": "🦁", "salary": 90000 },
                             { "id": "u_l", "name": "Lekhaa", "email": "", "color": "bg-rose-600", "relationship": "Spouse" } ] },
      "bills": { "upsert": [ { "id": "b_rent", "name": "Rent", "category": "housing", "amountType": "fixed", "amount": 15000,
                               "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "paymentMethod": "bank-transfer", "reminderDaysBefore": [3, 1],
                               "priority": "high", "status": "active", "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_l" } ] },
      "occurrences": { "upsert": [ { "id": "b_rent_2026-12-05", "billId": "b_rent", "dueDate": "2026-12-05", "amountDue": 15000, "estimated": false, "isException": false },
                                   { "id": "b_rent_2027-01-05", "billId": "b_rent", "dueDate": "2027-01-05", "amountDue": 15000, "estimated": false, "isException": false } ] },
      "subscriptions": { "upsert": [ { "id": "s_nf", "name": "Netflix", "category": "entertainment", "price": 649, "billingCycle": "monthly", "nextRenewalDate": "2027-01-02",
                                       "autoRenew": "yes", "status": "active", "reminderDaysBefore": [2], "priceHistory": [ { "effectiveOn": "2026-01-02", "price": 499 }, { "effectiveOn": "2026-07-02", "price": 649 } ],
                                       "createdOn": "2026-01-02", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" } ] },
      "payments": { "upsert": [ { "id": "p_1", "itemKind": "bill", "itemId": "b_rent", "occurrenceId": "b_rent_2026-12-05", "amount": 15000, "paidOn": "2026-12-04",
                                  "method": "upi", "paidByUserId": "u_l", "recordedAt": "2026-12-04T09:30:00.000Z" } ] },
      "vehicles": { "upsert": [ { "id": "v_1", "name": "Swift", "type": "car", "registration": "TN 01 AB 1234", "makeModel": "Maruti Swift", "purchaseDate": "2022-03-01",
                                  "fuelType": "petrol", "odometer": 42100, "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" } ] },
      "fuelLogs": { "upsert": [ { "id": "f_1", "vehicleId": "v_1", "date": "2026-12-10", "litres": 30.456, "totalCost": 3200.5, "odometer": 42100, "fullTank": true } ] },
      "maintenance": { "upsert": [ { "id": "m_1", "vehicleId": "v_1", "type": "service", "title": "Annual service", "date": "2026-11-01", "odometer": 41000, "cost": 6500, "nextDueOdometer": 51000 } ] },
      "vehicleDocuments": { "upsert": [ { "id": "d_1", "vehicleId": "v_1", "type": "puc", "label": "PUC", "expiresOn": "2027-05-01" } ] },
      "savingsGoals": { "upsert": [ { "id": "g_1", "name": "Nifty SIP", "kind": "sip", "targetAmount": 0, "plannedMonthly": 5000, "contributionDay": 5, "status": "active",
                                      "createdOn": "2026-01-01", "autoDebit": true, "currentValue": 61000, "valueUpdatedOn": "2026-12-01",
                                      "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k" } ] },
      "savingsTransactions": { "upsert": [ { "id": "t_1", "goalId": "g_1", "type": "contribution", "amount": 5000, "date": "2026-12-05", "byUserId": "u_k" } ] },
      "customReminders": { "upsert": [ { "id": "c_1", "title": "Renew passport", "date": "2027-02-01", "ownerUserId": "u_k" } ] },
      "reminderResolutions": { "upsert": [ { "id": "bill:b_rent_2026-12-05", "resolution": "completed" } ] },
      "upiTransactions": { "upsert": [ { "id": "ut_1", "date": "2026-11-01", "time": "20:13", "merchantRaw": "Paid to SAMOSA PARTY", "merchantNormalised": "SAMOSA PARTY",
                                         "upiReference": "630536142929", "accountLabel": "ICICI Bank 4203", "amount": 1420, "direction": "debit", "category": "food",
                                         "categorySource": "user-mapping", "reviewStatus": "confirmed", "importBatchId": "ub_1", "sourceType": "pdf", "paidByUserId": "u_k",
                                         "createdAt": "2026-12-20T10:00:00.000Z" } ] },
      "merchantMappings": { "upsert": [ { "id": "mm_1", "merchantKey": "SAMOSA PARTY", "category": "food", "isActive": true, "createdByUserId": "u_k",
                                          "createdAt": "2026-12-20T10:00:00.000Z", "updatedAt": "2026-12-20T10:00:00.000Z" } ] },
      "upiImports": { "upsert": [ { "id": "ub_1", "fileName": "gpay.pdf", "importedAt": "2026-12-20T10:00:00.000Z", "importedByUserId": "u_k", "rowCount": 1 } ] }
    }
    """;

    [Fact]
    public async Task Requires_sign_in()
    {
        var res = await _api.CreateClient().GetAsync("/api/data");
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task A_new_login_has_no_profiles_and_data_needs_one()
    {
        var c = _api.As(Guid.NewGuid());
        var list = JsonNode.Parse(await c.GetStringAsync("/api/profiles"))!;
        Assert.False(list["configured"]!.GetValue<bool>());
        Assert.Empty(list["profiles"]!.AsArray());

        var res = await c.GetAsync("/api/data");
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Contains("profile-required", await res.Content.ReadAsStringAsync());
        res = await c.PostAsync("/api/sync", Body("{}"));
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task The_first_profile_is_the_admin_and_sets_up_the_login()
    {
        var user = Guid.NewGuid();
        var c = _api.As(user);
        var res = await c.PostAsJsonAsync("/api/profiles", new { name = "Kamesh", pin = "4821", color = "bg-sky-600", currency = "USD", timezone = "America/New_York" });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        var created = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.Equal("admin", created["profile"]!["role"]!.GetValue<string>());
        Assert.DoesNotContain("4821", created.ToJsonString());
        c.DefaultRequestHeaders.Add("X-Profile-Token", created["token"]!.GetValue<string>());

        var data = await Data(c);
        Assert.True(data["account"]!["configured"]!.GetValue<bool>());
        Assert.Equal("USD", data["settings"]!["currency"]!.GetValue<string>());
        Assert.Equal("America/New_York", data["settings"]!["timezone"]!.GetValue<string>());
        Assert.Equal("admin", data["me"]!["role"]!.GetValue<string>());
        var me = data["users"]![0]!;
        Assert.True(me["hasPin"]!.GetValue<bool>());
        Assert.Equal($"{user}@example.com", me["email"]!.GetValue<string>());
        Assert.Null(me["pinHash"]);
        Assert.Null(data["household"]); // no household until a second person joins

        // The second person is a member and joins the household.
        var lekhaa = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        data = await Data(lekhaa);
        Assert.Equal("member", data["me"]!["role"]!.GetValue<string>());
        var members = data["household"]!["members"]!.AsArray();
        Assert.Equal(2, members.Count);
        Assert.Contains(members, m => m!["userId"]!.GetValue<string>() == created["profile"]!["id"]!.GetValue<string>() && m["role"]!.GetValue<string>() == "owner");

        // Names are unique per login, PINs must be 4 digits.
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsJsonAsync("/api/profiles", new { name = "lekhaa", pin = "2222" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/profiles", new { name = "Arun", pin = "12a4" })).StatusCode);
    }

    [Fact]
    public async Task Wrong_pins_lock_the_profile_and_the_password_resets_it()
    {
        var user = Guid.NewGuid();
        await _api.Owner(user);
        var c = _api.As(user);
        async Task<HttpResponseMessage> Unlock(string pin) => await c.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin });

        var res = await Unlock("0000");
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("4 tries left", await res.Content.ReadAsStringAsync());
        Assert.True((await Unlock("1234")).IsSuccessStatusCode); // a right PIN clears the count

        for (var i = 0; i < 4; i++) await Unlock("9999");
        Assert.Equal((HttpStatusCode)423, (await Unlock("9999")).StatusCode);
        Assert.Equal((HttpStatusCode)423, (await Unlock("1234")).StatusCode); // locked even with the right PIN

        // Forgot PIN: only after entering the account password.
        res = await c.PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "5555" });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Contains("password-required", await res.Content.ReadAsStringAsync());
        res = await _api.As(user, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "5555" });
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
        Assert.NotNull(JsonNode.Parse(await res.Content.ReadAsStringAsync())!["token"]);
        Assert.True((await Unlock("5555")).IsSuccessStatusCode);
    }

    [Fact]
    public async Task Nobody_can_set_someone_elses_pin_not_even_the_admin()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");

        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "3333" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "3333" })).StatusCode);
        Assert.True((await _api.As(user).PostAsJsonAsync("/api/profiles/u_l/unlock", new { pin = "1111" })).IsSuccessStatusCode);
    }

    [Fact]
    public async Task Everyone_can_change_their_own_pin_from_inside_their_profile_only()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");

        var res = await member.PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "4444", currentPin = "9999" });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.True((await member.PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "4444", currentPin = "1111" })).IsSuccessStatusCode);
        Assert.True((await admin.PostAsJsonAsync("/api/profiles/u_k/pin", new { pin = "8888", currentPin = "1234" })).IsSuccessStatusCode);

        // Knowing someone's PIN isn't enough to change it from your own profile, admin or not.
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "0000", currentPin = "4444" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _api.As(user).PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "0000", currentPin = "4444" })).StatusCode);

        var c = _api.As(user);
        Assert.True((await c.PostAsJsonAsync("/api/profiles/u_l/unlock", new { pin = "4444" })).IsSuccessStatusCode);
        Assert.True((await c.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin = "8888" })).IsSuccessStatusCode);
        // A change by the owner isn't reported as a reset.
        var wrong = JsonNode.Parse(await (await c.PostAsJsonAsync("/api/profiles/u_l/unlock", new { pin = "1111" })).Content.ReadAsStringAsync())!;
        Assert.Null(wrong["detail"]!["pinChangedAt"]);
    }

    [Fact]
    public async Task After_a_forgot_pin_reset_the_old_pin_says_when_it_was_changed()
    {
        var user = Guid.NewGuid();
        await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        var c = _api.As(user);
        var wrong = JsonNode.Parse(await (await c.PostAsJsonAsync("/api/profiles/u_l/unlock", new { pin = "0000" })).Content.ReadAsStringAsync())!;
        Assert.Null(wrong["detail"]!["pinChangedAt"]); // never reset

        Assert.True((await _api.As(user, justEnteredPassword: true).PostAsJsonAsync("/api/profiles/u_l/pin", new { pin = "2222" })).IsSuccessStatusCode);
        wrong = JsonNode.Parse(await (await c.PostAsJsonAsync("/api/profiles/u_l/unlock", new { pin = "1111" })).Content.ReadAsStringAsync())!;
        Assert.Equal("wrong-pin", wrong["code"]!.GetValue<string>());
        Assert.NotNull(wrong["detail"]!["pinChangedAt"]);
    }

    [Fact]
    public async Task A_forged_or_foreign_profile_token_is_ignored()
    {
        var user = Guid.NewGuid();
        var mine = await _api.Owner(user);
        var token = mine.DefaultRequestHeaders.GetValues("X-Profile-Token").Single();

        var other = _api.As(Guid.NewGuid());
        other.DefaultRequestHeaders.Add("X-Profile-Token", token); // another login reusing my token
        Assert.Equal(HttpStatusCode.Forbidden, (await other.GetAsync("/api/data")).StatusCode);

        var forged = _api.As(user);
        forged.DefaultRequestHeaders.Add("X-Profile-Token", "u_k");
        Assert.Equal(HttpStatusCode.Forbidden, (await forged.GetAsync("/api/data")).StatusCode);
    }

    [Fact]
    public async Task Every_module_round_trips_in_the_web_apps_shape()
    {
        var c = await _api.Owner();
        await Sync(c, FullUpload);
        var data = await Data(c);

        Assert.True(data["account"]!["configured"]!.GetValue<bool>());
        Assert.Equal(14, data["settings"]!["timelineDays"]!.GetValue<int>());
        Assert.False(data["settings"]!["channels"]!["email"]!.GetValue<bool>());
        Assert.Equal("mine", data["settings"]!["dashboardScope"]!.GetValue<string>());
        Assert.Equal("owner", data["household"]!["members"]![0]!["role"]!.GetValue<string>());
        Assert.Equal(2, data["users"]!.AsArray().Count);
        Assert.Equal("🦁", One(data, "users", "u_k")["avatar"]!.GetValue<string>());
        Assert.Null(One(data, "users", "u_k")["relationship"]); // optional fields are left out, not null

        var rent = One(data, "bills", "b_rent");
        Assert.Equal("monthly", rent["recurrence"]!["frequency"]!.GetValue<string>());
        Assert.Equal("2026-01-05", rent["recurrence"]!["startDate"]!.GetValue<string>());
        Assert.Equal("bank-transfer", rent["paymentMethod"]!.GetValue<string>());
        Assert.Equal("u_l", rent["responsibleUserId"]!.GetValue<string>());
        Assert.Equal(2, data["occurrences"]!.AsArray().Count);
        Assert.Equal(2, One(data, "subscriptions", "s_nf")["priceHistory"]!.AsArray().Count);
        Assert.Equal("b_rent_2026-12-05", One(data, "payments", "p_1")["occurrenceId"]!.GetValue<string>());
        Assert.Equal(30.456m, One(data, "fuelLogs", "f_1")["litres"]!.GetValue<decimal>());
        Assert.Equal(51000m, One(data, "maintenance", "m_1")["nextDueOdometer"]!.GetValue<decimal>());
        Assert.Equal("puc", One(data, "vehicleDocuments", "d_1")["type"]!.GetValue<string>());
        Assert.Equal(61000m, One(data, "savingsGoals", "g_1")["currentValue"]!.GetValue<decimal>());
        Assert.Equal("contribution", One(data, "savingsTransactions", "t_1")["type"]!.GetValue<string>());
        Assert.Equal("Renew passport", One(data, "customReminders", "c_1")["title"]!.GetValue<string>());
        Assert.Equal("completed", One(data, "reminderResolutions", "bill:b_rent_2026-12-05")["resolution"]!.GetValue<string>());
        var upi = One(data, "upiTransactions", "ut_1");
        Assert.Equal("user-mapping", upi["categorySource"]!.GetValue<string>());
        Assert.Equal("pdf", upi["sourceType"]!.GetValue<string>());
        Assert.Equal("Paid to SAMOSA PARTY", upi["merchantRaw"]!.GetValue<string>());
        Assert.Equal("SAMOSA PARTY", One(data, "merchantMappings", "mm_1")["merchantKey"]!.GetValue<string>());
        Assert.Equal(1, One(data, "upiImports", "ub_1")["rowCount"]!.GetValue<int>());
    }

    [Fact]
    public async Task Edits_and_deletes_apply_and_a_retried_batch_changes_nothing()
    {
        var c = await _api.Owner();
        await Sync(c, FullUpload);
        await Sync(c, FullUpload); // a retry after a dropped connection

        const string edit = """
        { "bills": { "upsert": [ { "id": "b_rent", "name": "House rent", "category": "housing", "amountType": "fixed", "amount": 16000,
                                   "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [], "priority": "normal", "status": "paused",
                                   "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_l", "responsibleUserId": "u_l" } ] },
          "occurrences": { "delete": [ "b_rent_2027-01-05" ] },
          "vehicles": { "delete": [ "v_1" ] }, "fuelLogs": { "delete": [ "f_1" ] }, "maintenance": { "delete": [ "m_1" ] }, "vehicleDocuments": { "delete": [ "d_1" ] },
          "reminderResolutions": { "delete": [ "bill:b_rent_2026-12-05" ] },
          "upiTransactions": { "upsert": [ { "id": "ut_1", "date": "2026-11-01", "merchantRaw": "Paid to SAMOSA PARTY", "merchantNormalised": "SAMOSA PARTY", "amount": 1420,
                                             "direction": "debit", "category": "groceries", "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "pdf",
                                             "paidByUserId": "u_k", "createdAt": "2026-12-20T10:00:00.000Z" } ] },
          "removeHousehold": true, "users": { "delete": [ "u_l" ] } }
        """;
        await Sync(c, edit);
        var data = await Data(c);

        var rent = One(data, "bills", "b_rent");
        Assert.Equal("House rent", rent["name"]!.GetValue<string>());
        Assert.Equal("paused", rent["status"]!.GetValue<string>());
        Assert.Null(rent["paymentMethod"]); // cleared fields are cleared, not kept
        Assert.Single(data["occurrences"]!.AsArray());
        Assert.Empty(data["vehicles"]!.AsArray());
        Assert.Empty(data["fuelLogs"]!.AsArray());
        Assert.Empty(data["reminderResolutions"]!.AsArray());
        Assert.Equal("groceries", One(data, "upiTransactions", "ut_1")["category"]!.GetValue<string>());
        Assert.Null(One(data, "upiTransactions", "ut_1")["time"]);
        Assert.Null(data["household"]);
        Assert.Single(data["users"]!.AsArray());
    }

    [Fact]
    public async Task Payments_are_append_only_except_for_the_receipt()
    {
        var c = await _api.Owner();
        await Sync(c, FullUpload);
        await Sync(c, """
        { "payments": { "upsert": [ { "id": "p_1", "itemKind": "bill", "itemId": "b_rent", "amount": 1, "paidOn": "2020-01-01", "paidByUserId": "u_k",
                                      "recordedAt": "2026-12-04T09:30:00.000Z",
                                      "receipt": { "path": "x/2026-12/r.pdf", "fileName": "rent.pdf", "contentType": "application/pdf", "size": 1234 } } ] } }
        """);
        var p = One(await Data(c), "payments", "p_1");
        Assert.Equal(15000m, p["amount"]!.GetValue<decimal>());
        Assert.Equal("2026-12-04", p["paidOn"]!.GetValue<string>());
        Assert.Equal("rent.pdf", p["receipt"]!["fileName"]!.GetValue<string>());
    }

    [Fact]
    public async Task One_login_never_sees_or_changes_another_logins_data()
    {
        var mine = await _api.Owner();
        var other = await _api.Owner();
        await Sync(mine, FullUpload);

        // Same ids from another login: stored separately, and deletes don't reach across.
        await Sync(other, """
        { "bills": { "upsert": [ { "id": "b_rent", "name": "Not yours", "category": "other", "amountType": "fixed", "amount": 1,
                                   "recurrence": { "frequency": "one-time", "startDate": "2026-01-01" }, "reminderDaysBefore": [], "priority": "low", "status": "active",
                                   "createdOn": "2026-12-20", "createdByUserId": "x", "ownerUserId": "x", "responsibleUserId": "x" } ] },
          "vehicles": { "delete": [ "v_1" ] }, "users": { "delete": [ "u_k" ] } }
        """);

        var otherData = await Data(other);
        Assert.Equal("Not yours", One(otherData, "bills", "b_rent")["name"]!.GetValue<string>());
        Assert.Single(otherData["users"]!.AsArray()); // only its own admin, who can't remove themselves
        Assert.Empty(otherData["upiTransactions"]!.AsArray());

        var myData = await Data(mine);
        Assert.Equal("Rent", One(myData, "bills", "b_rent")["name"]!.GetValue<string>());
        Assert.Single(myData["vehicles"]!.AsArray());
        Assert.Equal(2, myData["users"]!.AsArray().Count);
    }

    [Fact]
    public async Task Bad_values_are_rejected_and_nothing_is_saved()
    {
        var c = await _api.Owner();
        var res = await c.PostAsync("/api/sync", Body("""
        { "settings": { "importantThreshold": 1, "importantWindowDays": 1, "timelineDays": 1, "defaultReminderDays": [], "channels": { "inApp": true, "email": false },
                        "emailDigest": "off", "timezone": "UTC", "currency": "USD" },
          "upiTransactions": { "upsert": [ { "id": "ut_1", "date": "2026-11-01", "merchantRaw": "x", "merchantNormalised": "X", "amount": 1, "direction": "sideways",
                                             "category": "food", "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "csv", "paidByUserId": "u", "createdAt": "2026-12-20T10:00:00Z" } ] } }
        """));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);

        res = await c.PostAsync("/api/sync", Body("""{ "customReminders": { "upsert": [ { "id": "", "title": "x", "date": "2026-01-01", "ownerUserId": "u" } ] } }"""));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);

        var data = await Data(c);
        Assert.Equal("INR", data["settings"]!["currency"]!.GetValue<string>());
        Assert.Empty(data["customReminders"]!.AsArray());
    }
}
