using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Deleting the whole login: admin only, fresh password, "DELETE" typed, and nobody else's data touched.</summary>
public class AccountDeletionTests : IClassFixture<ApiFactory>
{
    readonly ApiFactory _api;
    public AccountDeletionTests(ApiFactory api) => _api = api;

    const string SomeData = """
    { "bills": { "upsert": [
        { "id": "b_rent", "name": "Rent", "category": "housing", "amountType": "fixed", "amount": 20000,
          "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [3], "priority": "normal", "status": "active",
          "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k" } ] },
      "payments": { "upsert": [ { "id": "p_rent", "itemKind": "bill", "itemId": "b_rent", "amount": 20000, "paidOn": "2026-12-05",
                                  "paidByUserId": "u_k", "recordedAt": "2026-12-05T10:00:00Z" } ] } }
    """;

    static async Task Sync(HttpClient c, string json)
    {
        var res = await c.PostAsync("/api/sync", new StringContent(json, Encoding.UTF8, "application/json"));
        Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
    }

    static async Task<(HttpStatusCode Status, string? Code)> Delete(HttpClient c, string? confirm = "DELETE")
    {
        var res = await c.PostAsJsonAsync("/api/account/delete", new { confirm });
        var text = await res.Content.ReadAsStringAsync();
        return (res.StatusCode, text.Length > 0 ? JsonNode.Parse(text)?["code"]?.GetValue<string>() : null);
    }

    static void PasswordJustEntered(HttpClient c) => c.DefaultRequestHeaders.Add(TestAuth.PasswordHeader, "1");

    [Fact]
    public async Task Only_the_admin_with_a_fresh_password_and_the_word_DELETE_can_delete()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        var member = await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, SomeData);

        PasswordJustEntered(member);
        Assert.Equal((HttpStatusCode.Forbidden, "admin-only"), await Delete(member));
        Assert.Equal((HttpStatusCode.Forbidden, "profile-required"), await Delete(_api.As(user, justEnteredPassword: true)));
        Assert.Equal((HttpStatusCode.Forbidden, "password-required"), await Delete(admin));
        PasswordJustEntered(admin);
        Assert.Equal((HttpStatusCode.BadRequest, "confirm-required"), await Delete(admin, "delete"));
        Assert.Equal((HttpStatusCode.BadRequest, "confirm-required"), await Delete(admin, null));

        // Nothing was deleted by any of those.
        var data = JsonNode.Parse(await admin.GetStringAsync("/api/data"))!.AsObject();
        Assert.Single(data["bills"]!.AsArray());
    }

    [Fact]
    public async Task Deleting_removes_every_profile_and_record_of_that_login_only()
    {
        var user = Guid.NewGuid();
        var admin = await _api.Owner(user);
        await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        await Sync(admin, SomeData);
        var other = await _api.Owner();
        await Sync(other, SomeData);

        PasswordJustEntered(admin);
        Assert.Equal((HttpStatusCode.NoContent, null), await Delete(admin));

        // Signing in again with the same (still unexpired) token finds a brand-new, empty login.
        var profiles = JsonNode.Parse(await _api.As(user).GetStringAsync("/api/profiles"))!;
        Assert.False(profiles["configured"]!.GetValue<bool>());
        Assert.Empty(profiles["profiles"]!.AsArray());
        // The other login is untouched.
        var theirs = JsonNode.Parse(await other.GetStringAsync("/api/data"))!.AsObject();
        Assert.Single(theirs["bills"]!.AsArray());
        Assert.Single(theirs["payments"]!.AsArray());
    }
}
