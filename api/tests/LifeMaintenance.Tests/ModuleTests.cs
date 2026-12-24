using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Loans and cards on bills, UPI matching fields, budgets, the documents vault and the activity history.</summary>
public class ModuleTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public ModuleTests(ApiFactory api) => _api = api;

    static async Task<JsonObject> Data(HttpClient c) => JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
    static async Task<JsonArray> Activity(HttpClient c) => JsonNode.Parse(await c.GetStringAsync("/api/activity"))!.AsArray();

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", new StringContent(json, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    const string LoanAndCard = """
    { "bills": { "upsert": [
        { "id": "b_emi", "name": "Home loan EMI", "category": "loan", "amountType": "fixed", "amount": 24000,
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [3], "priority": "high", "status": "active",
          "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k",
          "loan": { "principal": 2500000, "annualRate": 8.5, "tenureMonths": 240, "paidBefore": 12, "lender": "SBI" } },
        { "id": "b_card", "name": "HDFC card", "category": "credit-card", "amountType": "variable", "amount": 20000,
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-18" }, "reminderDaysBefore": [3], "priority": "high", "status": "active",
          "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k",
          "card": { "last4": "4203", "creditLimit": 300000, "issuer": "HDFC" }, "payeeUpiId": "landlord@okhdfc" } ] },
      "occurrences": { "upsert": [ { "id": "o_card", "billId": "b_card", "dueDate": "2027-01-18", "amountDue": 18450.5, "minimumDue": 922.5, "estimated": false, "isException": true } ] },
      "payments": { "upsert": [ { "id": "p_emi", "itemKind": "bill", "itemId": "b_emi", "amount": 24000, "paidOn": "2026-12-05", "paidByUserId": "u_k", "recordedAt": "2026-12-05T10:00:00Z" } ] },
      "upiTransactions": { "upsert": [ { "id": "ut_1", "date": "2026-12-05", "merchantRaw": "SBI", "merchantNormalised": "SBI", "amount": 24000, "direction": "debit", "category": "bills",
                                         "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "manual", "paidByUserId": "u_k", "createdAt": "2026-12-05T10:00:00Z",
                                         "linkedPaymentId": "p_emi" },
                                       { "id": "ut_2", "date": "2026-12-06", "merchantRaw": "Cafe", "merchantNormalised": "CAFE", "amount": 240, "direction": "debit", "category": "food",
                                         "categorySource": "manual", "reviewStatus": "confirmed", "sourceType": "manual", "paidByUserId": "u_k", "createdAt": "2026-12-06T10:00:00Z",
                                         "matchDismissed": true } ] },
      "budgets": { "upsert": [ { "id": "bg_food", "category": "food", "monthlyLimit": 8000, "createdByUserId": "u_k", "updatedAt": "2026-12-20T10:00:00Z" },
                               { "id": "bg_all", "monthlyLimit": 40000, "createdByUserId": "u_k", "updatedAt": "2026-12-20T10:00:00Z" } ] },
      "documents": { "upsert": [ { "id": "doc_pp", "title": "Kamesh passport", "kind": "passport", "number": "Z1234567", "holderUserId": "u_k", "expiresOn": "2031-04-01",
                                   "reminderDaysBefore": [180, 30], "ownerUserId": "u_k", "createdOn": "2026-12-20" } ] } }
    """;

    [Fact]
    public async Task Loans_cards_matches_budgets_and_documents_round_trip()
    {
        var c = await _api.Owner();
        await Sync(c, LoanAndCard);
        var d = await Data(c);
        JsonNode One(string col, string id) => d[col]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;

        var emi = One("bills", "b_emi");
        Assert.Equal(2500000m, emi["loan"]!["principal"]!.GetValue<decimal>());
        Assert.Equal(8.5m, emi["loan"]!["annualRate"]!.GetValue<decimal>());
        Assert.Equal(12, emi["loan"]!["paidBefore"]!.GetValue<int>());
        Assert.Null(emi["card"]);
        var card = One("bills", "b_card");
        Assert.Equal("4203", card["card"]!["last4"]!.GetValue<string>());
        Assert.Equal("landlord@okhdfc", card["payeeUpiId"]!.GetValue<string>());
        Assert.Equal(922.5m, One("occurrences", "o_card")["minimumDue"]!.GetValue<decimal>());
        Assert.Equal("p_emi", One("upiTransactions", "ut_1")["linkedPaymentId"]!.GetValue<string>());
        Assert.True(One("upiTransactions", "ut_2")["matchDismissed"]!.GetValue<bool>());
        Assert.Equal("food", One("budgets", "bg_food")["category"]!.GetValue<string>());
        Assert.Null(One("budgets", "bg_all")["category"]);
        var pp = One("documents", "doc_pp");
        Assert.Equal("passport", pp["kind"]!.GetValue<string>());
        Assert.Equal(2, pp["reminderDaysBefore"]!.AsArray().Count);
    }

    [Fact]
    public async Task Private_documents_are_only_seen_by_their_owner()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(member, """
        { "documents": { "upsert": [ { "id": "doc_l", "title": "Lekhaa's policy", "kind": "health-insurance", "reminderDaysBefore": [], "ownerUserId": "u_l", "isPrivate": true, "createdOn": "2026-12-20" },
                                     { "id": "doc_s", "title": "House lease", "kind": "lease", "reminderDaysBefore": [], "ownerUserId": "u_l", "createdOn": "2026-12-20" } ] } }
        """);
        await Sync(admin, """{ "documents": { "delete": [ "doc_l" ] } }""");

        Assert.Equal(["doc_s"], (await Data(admin))["documents"]!.AsArray().Select(x => x!["id"]!.GetValue<string>()).ToArray());
        Assert.Equal(2, (await Data(member))["documents"]!.AsArray().Count);
    }

    [Fact]
    public async Task The_activity_history_says_who_did_what_and_hides_private_items()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, LoanAndCard);
        await Sync(member, """
        { "bills": { "upsert": [ { "id": "b_secret", "name": "Surprise gift", "category": "other", "amountType": "fixed", "amount": 5000,
                                   "recurrence": { "frequency": "one-time", "startDate": "2027-01-01" }, "reminderDaysBefore": [], "priority": "normal", "status": "active",
                                   "createdOn": "2026-12-20", "createdByUserId": "u_l", "ownerUserId": "u_l", "responsibleUserId": "u_l", "isPrivate": true } ] },
          "payments": { "upsert": [ { "id": "p_secret", "itemKind": "bill", "itemId": "b_secret", "amount": 5000, "paidOn": "2026-12-21", "paidByUserId": "u_l", "recordedAt": "2026-12-21T10:00:00Z" } ] } }
        """);

        var seenByAdmin = await Activity(admin);
        Assert.Contains(seenByAdmin, a => a!["action"]!.GetValue<string>() == "paid" && a["label"]!.GetValue<string>() == "Home loan EMI" && a["amount"]!.GetValue<decimal>() == 24000m && a["profileId"]!.GetValue<string>() == "u_k");
        Assert.Contains(seenByAdmin, a => a!["action"]!.GetValue<string>() == "joined" && a["profileId"]!.GetValue<string>() == "u_l");
        Assert.DoesNotContain(seenByAdmin, a => a!["label"]!.GetValue<string>() == "Surprise gift"); // Lekhaa's private bill and its payment
        Assert.DoesNotContain(seenByAdmin, a => a!["privateTo"] is not null);                     // never sent

        var seenByMember = await Activity(member);
        Assert.Equal(2, seenByMember.Count(a => a!["label"]!.GetValue<string>() == "Surprise gift"));
        Assert.Equal("paid", seenByMember[0]!["action"]!.GetValue<string>()); // newest first

        // Syncing the same batch again changes nothing, so it adds no history.
        var before = (await Activity(admin)).Count;
        await Sync(admin, LoanAndCard);
        Assert.Equal(before, (await Activity(admin)).Count);
    }

    [Fact]
    public async Task Activity_needs_an_open_profile()
    {
        var res = await _api.As(Guid.NewGuid()).GetAsync("/api/activity");
        Assert.Equal(System.Net.HttpStatusCode.Forbidden, res.StatusCode);
        _ = await res.Content.ReadFromJsonAsync<JsonObject>();
    }

    [Fact]
    public async Task The_tour_stays_seen_once_a_profile_has_seen_it()
    {
        var c = await _api.Owner();
        static string Me(string extra) => $$"""
        { "users": { "upsert": [ { "id": "u_k", "name": "Kamesh", "email": "k@example.com", "color": "bg-sky-600"{{extra}} } ] } }
        """;
        JsonNode? Seen(JsonObject d) => d["users"]!.AsArray().Single(u => u!["id"]!.GetValue<string>() == "u_k")!["tourSeenAt"];

        Assert.Null(Seen(await Data(c)));
        await Sync(c, Me(", \"tourSeenAt\": \"2026-12-22T10:00:00Z\""));
        Assert.NotNull(Seen(await Data(c)));
        // A device that hasn't heard about it yet edits the profile: the tour must not come back.
        await Sync(c, Me(", \"salary\": 50000"));
        Assert.NotNull(Seen(await Data(c)));
    }

    [Fact]
    public async Task A_profiles_look_is_saved_with_it_and_only_known_values_are_kept()
    {
        var c = await _api.Owner();
        static string Me(string appearance) => $$"""
        { "users": { "upsert": [ { "id": "u_k", "name": "Kamesh", "email": "k@example.com", "color": "bg-sky-600", "appearance": {{appearance}} } ] } }
        """;
        JsonNode? Look(JsonObject d) => d["users"]!.AsArray().Single(u => u!["id"]!.GetValue<string>() == "u_k")!["appearance"];

        Assert.Null(Look(await Data(c)));
        await Sync(c, Me("""{ "theme": "dark", "textSize": "large", "palette": "forest" }"""));
        var look = Look(await Data(c))!;
        Assert.Equal("dark", look["theme"]!.GetValue<string>());
        Assert.Equal("large", look["textSize"]!.GetValue<string>());
        Assert.Equal("forest", look["palette"]!.GetValue<string>());

        // Anything the app doesn't know falls back to the default instead of being stored.
        await Sync(c, Me("""{ "theme": "neon", "textSize": "huge", "palette": "<script>" }"""));
        look = Look(await Data(c))!;
        Assert.Equal("light", look["theme"]!.GetValue<string>());
        Assert.Equal("normal", look["textSize"]!.GetValue<string>());
        Assert.Equal("ocean", look["palette"]!.GetValue<string>());
    }
}
