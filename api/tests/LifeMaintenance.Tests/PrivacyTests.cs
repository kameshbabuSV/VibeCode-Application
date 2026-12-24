using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Private records, and what members may and may not change.</summary>
public class PrivacyTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public PrivacyTests(ApiFactory api) => _api = api;

    static StringContent Body(string json) => new(json, Encoding.UTF8, "application/json");

    static async Task<JsonObject> Data(HttpClient c) => JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", Body(json));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    static string[] Ids(JsonObject data, string collection) => data[collection]!.AsArray().Select(x => x!["id"]!.GetValue<string>()).Order().ToArray();

    static string Bill(string id, string owner, bool isPrivate, string name = "Bill") => $$"""
        { "id": "{{id}}", "name": "{{name}}", "category": "other", "amountType": "fixed", "amount": 100,
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [], "priority": "normal", "status": "active",
          "createdOn": "2026-12-20", "createdByUserId": "{{owner}}", "ownerUserId": "{{owner}}", "responsibleUserId": "{{owner}}", "isPrivate": {{(isPrivate ? "true" : "false")}} }
        """;

    /// <summary>Kamesh (admin) and Lekhaa (member) on one login, each with a private and a shared bill.</summary>
    async Task<(HttpClient Admin, HttpClient Member, Guid User)> Household()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, $$"""
        { "bills": { "upsert": [ {{Bill("b_k_private", "u_k", true)}}, {{Bill("b_k_shared", "u_k", false)}} ] },
          "occurrences": { "upsert": [ { "id": "o_k", "billId": "b_k_private", "dueDate": "2027-01-05", "amountDue": 100, "estimated": false, "isException": false } ] },
          "payments": { "upsert": [ { "id": "p_k", "itemKind": "bill", "itemId": "b_k_private", "amount": 100, "paidOn": "2026-12-05", "paidByUserId": "u_k", "recordedAt": "2026-12-05T10:00:00Z" } ] },
          "customReminders": { "upsert": [ { "id": "c_k", "title": "Kamesh's secret", "date": "2027-01-01", "ownerUserId": "u_k", "isPrivate": true } ] },
          "incomes": { "upsert": [ { "id": "i_k_private", "source": "Side project", "kind": "freelance", "amount": 20000, "receivedOn": "2026-12-10", "receivedByUserId": "u_k",
                                     "repeatsMonthly": false, "ownerUserId": "u_k", "isPrivate": true, "createdOn": "2026-12-10" },
                                   { "id": "i_k_shared", "source": "Flat rent", "kind": "rental", "amount": 18000, "receivedOn": "2026-11-05", "receivedByUserId": "u_k",
                                     "repeatsMonthly": true, "ownerUserId": "u_k", "isPrivate": false, "createdOn": "2026-11-05" } ] } }
        """);
        await Sync(member, $$"""
        { "bills": { "upsert": [ {{Bill("b_l_private", "u_l", true)}}, {{Bill("b_l_shared", "u_l", false)}} ] },
          "vehicles": { "upsert": [ { "id": "v_l", "name": "Scooty", "type": "bike", "fuelType": "petrol", "odometer": 100, "createdByUserId": "u_l", "ownerUserId": "u_l", "responsibleUserId": "u_l", "isPrivate": true } ] },
          "fuelLogs": { "upsert": [ { "id": "f_l", "vehicleId": "v_l", "date": "2026-12-10", "litres": 3, "totalCost": 300, "odometer": 100, "fullTank": true } ] },
          "upiTransactions": { "upsert": [ { "id": "ut_l", "date": "2026-11-01", "merchantRaw": "Gift", "merchantNormalised": "GIFT", "amount": 999, "direction": "debit", "category": "shopping",
                                             "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "manual", "paidByUserId": "u_l", "createdAt": "2026-12-20T10:00:00Z", "isPrivate": true } ] } }
        """);
        return (admin, member, user);
    }

    [Fact]
    public async Task Private_records_and_what_hangs_off_them_are_seen_only_by_their_owner()
    {
        var (admin, member, _) = await Household();

        var a = await Data(admin);
        Assert.Equal(["b_k_private", "b_k_shared", "b_l_shared"], Ids(a, "bills")); // the admin doesn't see Lekhaa's private bill either
        Assert.Equal(["o_k"], Ids(a, "occurrences"));
        Assert.Empty(Ids(a, "vehicles"));
        Assert.Empty(Ids(a, "fuelLogs"));
        Assert.Empty(Ids(a, "upiTransactions"));
        Assert.True(a["bills"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == "b_k_private")!["isPrivate"]!.GetValue<bool>());

        var m = await Data(member);
        Assert.Equal(["b_k_shared", "b_l_private", "b_l_shared"], Ids(m, "bills"));
        Assert.Empty(Ids(m, "occurrences"));
        Assert.Empty(Ids(m, "payments"));
        Assert.Empty(Ids(m, "customReminders"));
        Assert.Equal(["i_k_shared"], Ids(m, "incomes"));
        Assert.Equal(["i_k_private", "i_k_shared"], Ids(a, "incomes"));
        Assert.Equal(["v_l"], Ids(m, "vehicles"));
        Assert.Equal(["f_l"], Ids(m, "fuelLogs"));
        Assert.Equal(["ut_l"], Ids(m, "upiTransactions"));
    }

    [Fact]
    public async Task Nobody_can_change_delete_or_add_to_someone_elses_private_records()
    {
        var (admin, member, _) = await Household();

        // Lekhaa guesses the ids of Kamesh's private records.
        await Sync(member, $$"""
        { "bills": { "upsert": [ {{Bill("b_k_private", "u_l", false, "Stolen")}} ] },
          "occurrences": { "delete": [ "o_k" ], "upsert": [ { "id": "o_new", "billId": "b_k_private", "dueDate": "2027-02-05", "amountDue": 1, "estimated": false, "isException": false } ] },
          "customReminders": { "delete": [ "c_k" ] },
          "payments": { "upsert": [ { "id": "p_k", "itemKind": "bill", "itemId": "b_k_private", "amount": 100, "paidOn": "2026-12-05", "paidByUserId": "u_k", "recordedAt": "2026-12-05T10:00:00Z",
                                      "receipt": { "path": "x", "fileName": "x.pdf", "contentType": "application/pdf", "size": 1 } } ] } }
        """);
        // And can't create a private record on someone else's behalf.
        await Sync(member, $$"""{ "bills": { "upsert": [ {{Bill("b_fake", "u_k", true)}} ] } }""");

        var a = await Data(admin);
        Assert.Equal("Bill", a["bills"]!.AsArray().Single(b => b!["id"]!.GetValue<string>() == "b_k_private")!["name"]!.GetValue<string>());
        Assert.DoesNotContain("b_fake", Ids(a, "bills"));
        Assert.Equal(["o_k"], Ids(a, "occurrences"));
        Assert.Equal(["c_k"], Ids(a, "customReminders"));
        Assert.Null(a["payments"]![0]!["receipt"]);
    }

    [Fact]
    public async Task Only_the_owner_can_make_a_shared_record_private()
    {
        var (admin, member, _) = await Household();
        // Lekhaa tries to hide Kamesh's shared bill from him by making it private and hers.
        await Sync(member, $$"""{ "bills": { "upsert": [ {{Bill("b_k_shared", "u_l", true)}} ] } }""");
        Assert.Contains("b_k_shared", Ids(await Data(admin), "bills"));

        // Kamesh can make his own bill private.
        await Sync(admin, $$"""{ "bills": { "upsert": [ {{Bill("b_k_shared", "u_k", true)}} ] } }""");
        Assert.DoesNotContain("b_k_shared", Ids(await Data(member), "bills"));
    }

    [Fact]
    public async Task Members_cannot_change_settings_the_household_roles_or_other_people()
    {
        var (admin, member, user) = await Household();
        await _api.NewProfile(user, "u_a", "Arun", "2222");

        await Sync(member, """
        { "account": { "configured": false },
          "settings": { "importantThreshold": 1, "importantWindowDays": 1, "timelineDays": 1, "defaultReminderDays": [], "channels": { "inApp": true, "email": true },
                        "emailDigest": "off", "timezone": "UTC", "currency": "USD" },
          "household": { "id": "h_x", "name": "Lekhaa's house", "contributionModel": "equal", "members": [] },
          "users": { "upsert": [ { "id": "u_l", "name": "Lekhaa K", "email": "", "color": "bg-rose-600", "role": "admin" },
                                 { "id": "u_a", "name": "Renamed by Lekhaa", "email": "", "color": "bg-rose-600" },
                                 { "id": "u_new", "name": "Sneaky", "email": "", "color": "bg-rose-600" } ],
                     "delete": [ "u_k" ] } }
        """);

        var d = await Data(admin);
        Assert.True(d["account"]!["configured"]!.GetValue<bool>());
        Assert.Equal("INR", d["settings"]!["currency"]!.GetValue<string>());
        Assert.Equal("Our household", d["household"]!["name"]!.GetValue<string>());
        var users = d["users"]!.AsArray().ToDictionary(u => u!["id"]!.GetValue<string>(), u => u!);
        Assert.Equal(["u_a", "u_k", "u_l"], users.Keys.Order().ToArray());
        Assert.Equal("Lekhaa K", users["u_l"]["name"]!.GetValue<string>()); // her own profile: yes
        Assert.Equal("member", users["u_l"]["role"]!.GetValue<string>());   // her role: no
        Assert.True(users["u_l"]["hasPin"]!.GetValue<bool>());               // and her PIN survives the edit
        Assert.Equal("Arun", users["u_a"]["name"]!.GetValue<string>());

        // The admin can rename the household and change settings.
        await Sync(admin, """{ "household": { "id": "h_x", "name": "Home", "contributionModel": "assigned", "members": [] } }""");
        Assert.Equal("Home", (await Data(member))["household"]!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task Removing_a_member_removes_their_private_records_and_ends_their_session()
    {
        var (admin, member, _) = await Household();
        Assert.Equal(System.Net.HttpStatusCode.OK, (await member.GetAsync("/api/data")).StatusCode);

        await Sync(admin, """{ "users": { "delete": [ "u_l" ] } }""");

        Assert.Equal(System.Net.HttpStatusCode.Forbidden, (await member.GetAsync("/api/data")).StatusCode);
        var list = JsonNode.Parse(await admin.GetStringAsync("/api/profiles"))!["profiles"]!.AsArray();
        Assert.Single(list);

        var a = await Data(admin);
        Assert.Equal(["b_k_private", "b_k_shared", "b_l_shared"], Ids(a, "bills")); // her shared bill stays with the household
    }

    [Fact]
    public async Task A_removed_members_private_records_are_deleted_not_handed_over()
    {
        var (admin, _, user) = await Household();
        await Sync(admin, """{ "users": { "delete": [ "u_l" ] } }""");

        // A new Lekhaa profile with the same id must not inherit the old private data.
        var again = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        var d = await Data(again);
        Assert.Equal(["b_k_shared", "b_l_shared"], Ids(d, "bills"));
        Assert.Empty(Ids(d, "vehicles"));
        Assert.Empty(Ids(d, "fuelLogs"));
        Assert.Empty(Ids(d, "upiTransactions"));
    }
}
