using System.Text;
using System.Text.Json.Nodes;
using LifeMaintenance.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace LifeMaintenance.Tests;

/// <summary>
/// The same sync checks against the real PostgreSQL database (jsonb columns, decimals, enums as text).
/// Opt-in: set LM_PG_TESTS=1. Uses the API's user-secrets connection, signs in as a throwaway
/// login, and deletes that login (and so all its rows) at the end.
/// </summary>
public class PostgresSyncTests
{
    static string? ConnectionString()
    {
        if (Environment.GetEnvironmentVariable("LM_PG_TESTS") != "1") return null;
        var config = new ConfigurationBuilder().AddUserSecrets(typeof(Program).Assembly).Build();
        var cs = config.GetConnectionString("Default");
        if (string.IsNullOrEmpty(cs)) return null;
        return config["Database:Password"] is { Length: > 0 } pw ? new Npgsql.NpgsqlConnectionStringBuilder(cs) { Password = pw }.ConnectionString : cs;
    }

    class PgFactory(string cs) : ApiFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.ConfigureTestServices(s =>
            {
                s.RemoveAll<DbContextOptions<AppDbContext>>();
                s.RemoveAll<IDbContextOptionsConfiguration<AppDbContext>>();
                s.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs).UseSnakeCaseNamingConvention());
            });
        }
    }

    [Fact]
    public async Task Upload_edit_and_read_back_on_postgres()
    {
        if (ConnectionString() is not { } cs) return; // not opted in
        await using var api = new PgFactory(cs);
        var user = Guid.NewGuid();
        try
        {
            var c = await api.Owner(user);
            var res = await c.PostAsync("/api/sync", new StringContent(SyncTests.FullUploadJson, Encoding.UTF8, "application/json"));
            Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
            // Retrying the same batch must not fail on Postgres's unique keys.
            res = await c.PostAsync("/api/sync", new StringContent(SyncTests.FullUploadJson, Encoding.UTF8, "application/json"));
            Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());

            var data = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
            JsonNode One(string col, string id) => data[col]!.AsArray().Single(x => x!["id"]!.GetValue<string>() == id)!;
            Assert.True(data["account"]!["configured"]!.GetValue<bool>());
            Assert.Equal("monthly", One("bills", "b_rent")["recurrence"]!["frequency"]!.GetValue<string>());
            Assert.Equal(2, One("subscriptions", "s_nf")["priceHistory"]!.AsArray().Count);
            Assert.Equal(30.456m, One("fuelLogs", "f_1")["litres"]!.GetValue<decimal>());
            Assert.Equal(3200.5m, One("fuelLogs", "f_1")["totalCost"]!.GetValue<decimal>());
            Assert.Equal("owner", data["household"]!["members"]![0]!["role"]!.GetValue<string>());
            Assert.False(data["settings"]!["channels"]!["email"]!.GetValue<bool>());
            Assert.Equal("user-mapping", One("upiTransactions", "ut_1")["categorySource"]!.GetValue<string>());
            Assert.Equal("completed", One("reminderResolutions", "bill:b_rent_2026-12-05")["resolution"]!.GetValue<string>());

            // Replace the household, attach a receipt, delete a vehicle.
            res = await c.PostAsync("/api/sync", new StringContent("""
            { "household": { "id": "h_2", "name": "New home", "contributionModel": "equal", "members": [] },
              "payments": { "upsert": [ { "id": "p_1", "itemKind": "bill", "itemId": "b_rent", "amount": 1, "paidOn": "2020-01-01", "paidByUserId": "u_k", "recordedAt": "2026-12-04T09:30:00Z",
                                          "receipt": { "path": "x/r.pdf", "fileName": "r.pdf", "contentType": "application/pdf", "size": 10 } } ] },
              "vehicles": { "delete": [ "v_1" ] } }
            """, Encoding.UTF8, "application/json"));
            Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
            data = JsonNode.Parse(await c.GetStringAsync("/api/data"))!.AsObject();
            Assert.Equal("h_2", data["household"]!["id"]!.GetValue<string>());
            Assert.Equal("r.pdf", One("payments", "p_1")["receipt"]!["fileName"]!.GetValue<string>());
            Assert.Equal(15000m, One("payments", "p_1")["amount"]!.GetValue<decimal>());
            Assert.Empty(data["vehicles"]!.AsArray());

            // A member doesn't see the admin's private bill (and its payment) on Postgres either.
            res = await c.PostAsync("/api/sync", new StringContent("""
            { "bills": { "upsert": [ { "id": "b_rent", "name": "Rent", "category": "housing", "amountType": "fixed", "amount": 15000,
                                       "recurrence": { "frequency": "monthly", "startDate": "2026-01-05" }, "reminderDaysBefore": [], "priority": "high", "status": "active",
                                       "createdOn": "2026-12-20", "createdByUserId": "u_k", "ownerUserId": "u_k", "responsibleUserId": "u_k", "isPrivate": true } ] } }
            """, Encoding.UTF8, "application/json"));
            Assert.True(res.IsSuccessStatusCode, await res.Content.ReadAsStringAsync());
            var member = await api.NewProfile(user, "u_m", "Member", "1111");
            var seen = JsonNode.Parse(await member.GetStringAsync("/api/data"))!.AsObject();
            Assert.Empty(seen["bills"]!.AsArray());
            Assert.Empty(seen["payments"]!.AsArray());
            Assert.Equal("member", seen["me"]!["role"]!.GetValue<string>());
        }
        finally
        {
            // Remove the throwaway login; every row hangs off it and goes with it.
            using var scope = api.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Accounts.Where(a => a.AuthUserId == user).ExecuteDeleteAsync();
        }
    }
}
