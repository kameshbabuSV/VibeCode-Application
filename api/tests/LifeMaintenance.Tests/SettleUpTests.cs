using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Settle up: on-behalf payments, settle entries, queries and the payer's UPI ID.</summary>
public class SettleUpTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public SettleUpTests(ApiFactory api) => _api = api;

    static async Task<JsonObject> Data(HttpClient c) => JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
    static JsonNode One(JsonObject d, string col, string id) => d[col]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", new StringContent(json, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    const string Bill = """
    { "bills": { "upsert": [
        { "id": "b_power", "name": "Electricity", "category": "utilities", "amountType": "variable", "amount": 2000,
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-10" }, "reminderDaysBefore": [3], "priority": "normal", "status": "active",
          "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_l", "responsibleUserId": "u_l" } ] },
      "payments": { "upsert": [ { "id": "p_power", "itemKind": "bill", "itemId": "b_power", "amount": 2140, "paidOn": "2026-12-10",
                                  "paidByUserId": "u_k", "onBehalfOfUserId": "u_l", "recordedAt": "2026-12-10T10:00:00Z" } ] } }
    """;

    [Fact]
    public async Task On_behalf_payments_and_settle_entries_are_shared_with_the_household()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, Bill);
        await Sync(admin, """
        { "settleEntries": { "upsert": [
            { "id": "se_bus", "kind": "expense", "title": "Bus tickets", "amount": 1200, "date": "2026-12-12", "paidByUserId": "u_k", "forUserId": "u_l",
              "method": "upi", "createdByUserId": "u_k", "createdAt": "2026-12-12T09:00:00Z", "upiTransactionId": "ut_redbus" } ] } }
        """);

        // The member who owes sees both, and queries the bus fare.
        var d = await Data(member);
        Assert.Equal("u_l", One(d, "payments", "p_power")["onBehalfOfUserId"]!.GetValue<string>());
        var bus = One(d, "settleEntries", "se_bus");
        Assert.Equal("expense", bus["kind"]!.GetValue<string>());
        Assert.Equal(1200m, bus["amount"]!.GetValue<decimal>());
        Assert.Equal("ut_redbus", bus["upiTransactionId"]!.GetValue<string>());
        await Sync(member, """
        { "settleEntries": { "upsert": [
            { "id": "se_bus", "kind": "expense", "title": "Bus tickets", "amount": 1200, "date": "2026-12-12", "paidByUserId": "u_k", "forUserId": "u_l",
              "method": "upi", "createdByUserId": "u_k", "createdAt": "2026-12-12T09:00:00Z",
              "query": { "byUserId": "u_l", "reason": "I paid for my own ticket", "at": "2026-12-13T08:00:00Z" } },
            { "id": "se_back", "kind": "settlement", "amount": 1000, "date": "2026-12-14", "paidByUserId": "u_l", "forUserId": "u_k",
              "method": "upi", "createdByUserId": "u_l", "createdAt": "2026-12-14T08:00:00Z" } ] } }
        """);

        d = await Data(admin);
        Assert.Equal("I paid for my own ticket", One(d, "settleEntries", "se_bus")["query"]!["reason"]!.GetValue<string>());
        Assert.Equal("settlement", One(d, "settleEntries", "se_back")["kind"]!.GetValue<string>());
        var history = JsonNode.Parse(await admin.GetStringAsync("/api/activity"))!.AsArray();
        Assert.Contains(history, a => a!["collection"]!.GetValue<string>() == "settleEntries" && a["label"]!.GetValue<string>().Contains("Bus tickets"));
        Assert.Contains(history, a => a!["label"]!.GetValue<string>() == "settle-up payment from Lekhaa to Kamesh");
    }

    [Fact]
    public async Task Who_owes_for_a_payment_can_change_but_its_amount_cannot()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, Bill);
        // Turned into a gift (nobody owes), and an attempt to change the recorded amount.
        await Sync(admin, """
        { "payments": { "upsert": [ { "id": "p_power", "itemKind": "bill", "itemId": "b_power", "amount": 9999, "paidOn": "2026-12-10",
                                      "paidByUserId": "u_k", "recordedAt": "2026-12-10T10:00:00Z" } ] } }
        """);
        var p = One(await Data(admin), "payments", "p_power");
        Assert.Null(p["onBehalfOfUserId"]);
        Assert.Equal(2140m, p["amount"]!.GetValue<decimal>());
    }

    [Fact]
    public async Task A_profile_keeps_its_upi_id()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var me = One(await Data(admin), "users", "u_k").AsObject();
        me["upiId"] = "kamesh@okicici";
        await Sync(admin, $$"""{ "users": { "upsert": [ {{me.ToJsonString()}} ] } }""");
        Assert.Equal("kamesh@okicici", One(await Data(admin), "users", "u_k")["upiId"]!.GetValue<string>());
    }
}
