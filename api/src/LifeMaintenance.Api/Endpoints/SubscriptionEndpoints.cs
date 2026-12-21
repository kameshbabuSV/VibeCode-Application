using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

public record PricePointDto(DateOnly EffectiveOn, decimal Price);
public record SubscriptionDto(
    Guid Id, string Name, SubscriptionCategory Category, decimal Price, BillingCycle BillingCycle, DateOnly NextRenewalDate,
    PaymentMethod? PaymentMethod, AutoRenew AutoRenew, SubscriptionStatus Status, DateOnly? TrialEndsOn, int[] ReminderDaysBefore,
    List<PricePointDto> PriceHistory, string? Notes, DateOnly CreatedOn, Guid CreatedByUserId, Guid OwnerUserId, Guid ResponsibleUserId);
public record SubscriptionInput(
    string Name, SubscriptionCategory Category, decimal Price, BillingCycle BillingCycle, DateOnly NextRenewalDate,
    PaymentMethod? PaymentMethod, AutoRenew AutoRenew, SubscriptionStatus Status, DateOnly? TrialEndsOn, int[]? ReminderDaysBefore,
    string? Notes, Guid? OwnerUserId, Guid? ResponsibleUserId);
/// <summary>Marks the current period renewed: records the payment and moves the renewal date one cycle on.</summary>
public record RenewInput(decimal? Amount, DateOnly? PaidOn, PaymentMethod? Method, Guid? PaidByUserId);

public static class SubscriptionEndpoints
{
    public static void MapSubscriptionEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/subscriptions").RequireAuthorization().WithTags("Subscriptions");

        api.MapGet("/", async (AppDbContext db) =>
            (await db.Subscriptions.AsNoTracking().Include(s => s.PriceHistory).OrderBy(s => s.Name).ToListAsync()).Select(ToDto));

        api.MapPost("/", async (SubscriptionInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.Price < 0) return Results.BadRequest(new { error = "Name and a price are required." });
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var today = AccountEndpoints.Today(await db.Settings.AsNoTracking().FirstOrDefaultAsync());
            var sub = new Subscription { CreatedByProfileId = me.ProfileId, CreatedOn = today };
            Apply(sub, input, me.ProfileId);
            sub.PriceHistory.Add(new SubscriptionPrice { EffectiveOn = today, Price = input.Price });
            db.Subscriptions.Add(sub);
            await db.SaveChangesAsync();
            return Results.Created($"/api/subscriptions/{sub.Id}", ToDto(sub));
        });

        api.MapPut("/{id:guid}", async (Guid id, SubscriptionInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (string.IsNullOrWhiteSpace(input.Name) || input.Price < 0) return Results.BadRequest(new { error = "Name and a price are required." });
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var sub = await db.Subscriptions.Include(s => s.PriceHistory).SingleOrDefaultAsync(s => s.Id == id);
            if (sub is null) return Results.NotFound();
            if (sub.Price != input.Price)
            {
                // A price change is kept as history rather than overwriting the past.
                var today = AccountEndpoints.Today(await db.Settings.AsNoTracking().FirstOrDefaultAsync());
                sub.PriceHistory.Add(new SubscriptionPrice { EffectiveOn = today, Price = input.Price });
            }
            Apply(sub, input, me.ProfileId);
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(sub));
        });

        api.MapDelete("/{id:guid}", async (Guid id, AppDbContext db, CurrentAccount me) =>
        {
            var sub = await db.Subscriptions.FindAsync(id);
            if (sub is null) return Results.NotFound();
            if (sub.OwnerProfileId != me.ProfileId) return Results.Json(new { error = "Only the owner can delete it." }, statusCode: 403);
            db.Subscriptions.Remove(sub);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        api.MapPatch("/{id:guid}/ownership", async (Guid id, OwnershipChange input, AppDbContext db, CurrentAccount me) =>
        {
            var sub = await db.Subscriptions.Include(s => s.PriceHistory).SingleOrDefaultAsync(s => s.Id == id);
            if (sub is null) return Results.NotFound();
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            if (input.OwnerUserId is { } owner && owner != sub.OwnerProfileId)
            {
                if (sub.OwnerProfileId != me.ProfileId) return Results.Json(new { error = "Only the owner can transfer ownership." }, statusCode: 403);
                sub.OwnerProfileId = owner;
            }
            if (input.ResponsibleUserId is { } responsible) sub.ResponsibleProfileId = responsible;
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(sub));
        });

        api.MapPost("/{id:guid}/renew", async (Guid id, RenewInput input, AppDbContext db, CurrentAccount me) =>
        {
            var sub = await db.Subscriptions.Include(s => s.PriceHistory).SingleOrDefaultAsync(s => s.Id == id);
            if (sub is null) return Results.NotFound();
            if (!await Profiles.AllValid(db, input.PaidByUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var today = AccountEndpoints.Today(await db.Settings.AsNoTracking().FirstOrDefaultAsync());
            db.Payments.Add(new Payment
            {
                ItemKind = PaymentItemKind.Subscription,
                ItemId = sub.Id,
                Amount = input.Amount ?? sub.Price,
                PaidOn = input.PaidOn ?? today,
                Method = input.Method ?? sub.PaymentMethod,
                PaidByProfileId = input.PaidByUserId ?? me.ProfileId,
            });
            sub.NextRenewalDate = Recurrence.NextRenewal(sub.NextRenewalDate, sub.BillingCycle);
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(sub));
        });
    }

    static void Apply(Subscription s, SubscriptionInput i, Guid me)
    {
        s.Name = i.Name.Trim();
        s.Category = i.Category;
        s.Price = i.Price;
        s.BillingCycle = i.BillingCycle;
        s.NextRenewalDate = i.NextRenewalDate;
        s.PaymentMethod = i.PaymentMethod;
        s.AutoRenew = i.AutoRenew;
        s.Status = i.Status;
        s.TrialEndsOn = i.TrialEndsOn;
        s.ReminderDaysBefore = i.ReminderDaysBefore ?? [];
        s.Notes = i.Notes;
        s.OwnerProfileId = i.OwnerUserId ?? (s.OwnerProfileId == Guid.Empty ? me : s.OwnerProfileId);
        s.ResponsibleProfileId = i.ResponsibleUserId ?? (s.ResponsibleProfileId == Guid.Empty ? me : s.ResponsibleProfileId);
    }

    public static SubscriptionDto ToDto(Subscription s) => new(s.Id, s.Name, s.Category, s.Price, s.BillingCycle, s.NextRenewalDate,
        s.PaymentMethod, s.AutoRenew, s.Status, s.TrialEndsOn, s.ReminderDaysBefore,
        s.PriceHistory.OrderBy(p => p.EffectiveOn).Select(p => new PricePointDto(p.EffectiveOn, p.Price)).ToList(),
        s.Notes, s.CreatedOn, s.CreatedByProfileId, s.OwnerProfileId, s.ResponsibleProfileId);
}
