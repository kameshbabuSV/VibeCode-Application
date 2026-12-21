using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

public record RecurrenceDto(Frequency Frequency, DateOnly StartDate, int? IntervalDays, DateOnly? EndDate);
public record BillDto(
    Guid Id, string Name, BillCategory Category, AmountType AmountType, decimal Amount, RecurrenceDto Recurrence,
    PaymentMethod? PaymentMethod, int[] ReminderDaysBefore, Priority Priority, string? Notes, BillStatus Status, DateOnly CreatedOn,
    Guid CreatedByUserId, Guid OwnerUserId, Guid ResponsibleUserId);
public record OccurrenceDto(Guid Id, Guid BillId, DateOnly DueDate, decimal AmountDue, bool Estimated, bool IsException);
public record BillInput(
    string Name, BillCategory Category, AmountType AmountType, decimal Amount, RecurrenceDto Recurrence,
    PaymentMethod? PaymentMethod, int[]? ReminderDaysBefore, Priority Priority, string? Notes, BillStatus Status,
    Guid? OwnerUserId, Guid? ResponsibleUserId);
public record OccurrenceChange(decimal? AmountDue, DateOnly? DueDate);
public record OwnershipChange(Guid? OwnerUserId, Guid? ResponsibleUserId);
public record PaymentDto(Guid Id, PaymentItemKind ItemKind, Guid ItemId, Guid? OccurrenceId, decimal Amount, DateOnly PaidOn,
    PaymentMethod? Method, Guid PaidByUserId, string? Note, DateTimeOffset RecordedAt);
/// <summary>ActualAmount: for a variable bill, the real bill amount replaces the estimate on that occurrence.</summary>
public record PaymentInput(PaymentItemKind ItemKind, Guid ItemId, Guid? OccurrenceId, decimal Amount, DateOnly PaidOn,
    PaymentMethod? Method, Guid? PaidByUserId, string? Note, decimal? ActualAmount);

public static class BillEndpoints
{
    public static void MapBillEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization().WithTags("Bills & payments");

        api.MapGet("/bills", async (AppDbContext db) =>
        {
            var bills = await db.Bills.AsNoTracking().OrderBy(b => b.Name).ToListAsync();
            var occurrences = await db.BillOccurrences.AsNoTracking().OrderBy(o => o.DueDate).ToListAsync();
            return new { bills = bills.Select(ToDto), occurrences = occurrences.Select(ToDto) };
        });

        api.MapGet("/bills/{id:guid}", async (Guid id, AppDbContext db) =>
        {
            var bill = await db.Bills.AsNoTracking().Include(b => b.Occurrences).SingleOrDefaultAsync(b => b.Id == id);
            return bill is null ? Results.NotFound() : Results.Ok(new { bill = ToDto(bill), occurrences = bill.Occurrences.OrderBy(o => o.DueDate).Select(ToDto) });
        });

        api.MapPost("/bills", async (BillInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (Validate(input) is { } error) return Results.BadRequest(new { error });
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var today = await Today(db);
            var bill = new Bill { CreatedByProfileId = me.ProfileId, CreatedOn = today };
            Apply(bill, input, me.ProfileId);
            db.Bills.Add(bill);
            var (add, _) = OccurrenceSync.Sync(bill, [], new HashSet<Guid>(), today, isNew: true);
            db.BillOccurrences.AddRange(add);
            await db.SaveChangesAsync();
            return Results.Created($"/api/bills/{bill.Id}", new { bill = ToDto(bill), occurrences = add.Select(ToDto) });
        });

        api.MapPut("/bills/{id:guid}", async (Guid id, BillInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (Validate(input) is { } error) return Results.BadRequest(new { error });
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var bill = await db.Bills.Include(b => b.Occurrences).SingleOrDefaultAsync(b => b.Id == id);
            if (bill is null) return Results.NotFound();
            Apply(bill, input, me.ProfileId);
            await SyncAsync(db, bill, await Today(db));
            await db.SaveChangesAsync();
            return Results.Ok(new { bill = ToDto(bill), occurrences = bill.Occurrences.OrderBy(o => o.DueDate).Select(ToDto) });
        });

        // Only the owner deletes a bill. Its payments stay in history.
        api.MapDelete("/bills/{id:guid}", async (Guid id, AppDbContext db, CurrentAccount me) =>
        {
            var bill = await db.Bills.FindAsync(id);
            if (bill is null) return Results.NotFound();
            if (bill.OwnerProfileId != me.ProfileId) return Results.Json(new { error = "Only the bill's owner can delete it." }, statusCode: 403);
            db.Bills.Remove(bill);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Make someone responsible, or transfer ownership (owner only).
        api.MapPatch("/bills/{id:guid}/ownership", async (Guid id, OwnershipChange input, AppDbContext db, CurrentAccount me) =>
        {
            var bill = await db.Bills.FindAsync(id);
            if (bill is null) return Results.NotFound();
            if (!await Profiles.AllValid(db, input.OwnerUserId, input.ResponsibleUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            if (input.OwnerUserId is { } owner && owner != bill.OwnerProfileId)
            {
                if (bill.OwnerProfileId != me.ProfileId) return Results.Json(new { error = "Only the owner can transfer ownership." }, statusCode: 403);
                bill.OwnerProfileId = owner;
            }
            if (input.ResponsibleUserId is { } responsible) bill.ResponsibleProfileId = responsible;
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(bill));
        });

        // Change one occurrence only (e.g. this month's actual electricity amount).
        api.MapPatch("/occurrences/{id:guid}", async (Guid id, OccurrenceChange input, AppDbContext db) =>
        {
            var occ = await db.BillOccurrences.FindAsync(id);
            if (occ is null) return Results.NotFound();
            if (input.AmountDue is { } amount)
            {
                if (amount < 0) return Results.BadRequest(new { error = "Amount can't be negative." });
                occ.AmountDue = amount;
                occ.Estimated = false;
            }
            if (input.DueDate is { } due) occ.DueDate = due;
            occ.IsException = true;
            await db.SaveChangesAsync();
            return Results.Ok(ToDto(occ));
        });

        api.MapGet("/payments", async (AppDbContext db) =>
            (await db.Payments.AsNoTracking().OrderByDescending(p => p.PaidOn).ThenByDescending(p => p.RecordedAt).ToListAsync()).Select(ToDto));

        // Payments are append-only: there is no update or delete.
        api.MapPost("/payments", async (PaymentInput input, AppDbContext db, CurrentAccount me) =>
        {
            if (input.Amount <= 0) return Results.BadRequest(new { error = "Amount must be more than zero." });
            if (!await Profiles.AllValid(db, input.PaidByUserId)) return Results.BadRequest(new { error = "Unknown profile." });
            var exists = input.ItemKind == PaymentItemKind.Bill
                ? await db.Bills.AnyAsync(b => b.Id == input.ItemId)
                : await db.Subscriptions.AnyAsync(s => s.Id == input.ItemId);
            if (!exists) return Results.BadRequest(new { error = "Unknown item." });

            if (input.OccurrenceId is { } occId)
            {
                var occ = await db.BillOccurrences.SingleOrDefaultAsync(o => o.Id == occId && o.BillId == input.ItemId);
                if (occ is null) return Results.BadRequest(new { error = "Unknown occurrence." });
                if (input.ActualAmount is { } actual && occ.Estimated)
                {
                    occ.AmountDue = actual;
                    occ.Estimated = false;
                }
            }
            var payment = new Payment
            {
                ItemKind = input.ItemKind,
                ItemId = input.ItemId,
                OccurrenceId = input.OccurrenceId,
                Amount = input.Amount,
                PaidOn = input.PaidOn,
                Method = input.Method,
                PaidByProfileId = input.PaidByUserId ?? me.ProfileId,
                Note = input.Note,
            };
            db.Payments.Add(payment);
            await db.SaveChangesAsync();
            return Results.Created($"/api/payments/{payment.Id}", ToDto(payment));
        });
    }

    static string? Validate(BillInput i)
    {
        if (string.IsNullOrWhiteSpace(i.Name)) return "Name is required.";
        if (i.Amount < 0) return "Amount can't be negative.";
        if (i.Recurrence.Frequency == Frequency.Custom && i.Recurrence.IntervalDays is null or < 1) return "Custom repeat needs a number of days.";
        if (i.Recurrence.EndDate < i.Recurrence.StartDate) return "End date is before the start date.";
        return null;
    }

    static void Apply(Bill b, BillInput i, Guid me)
    {
        b.Name = i.Name.Trim();
        b.Category = i.Category;
        b.AmountType = i.AmountType;
        b.Amount = i.Amount;
        b.Frequency = i.Recurrence.Frequency;
        b.StartDate = i.Recurrence.StartDate;
        b.IntervalDays = i.Recurrence.Frequency == Frequency.Custom ? i.Recurrence.IntervalDays : null;
        b.EndDate = i.Recurrence.EndDate;
        b.PaymentMethod = i.PaymentMethod;
        b.ReminderDaysBefore = i.ReminderDaysBefore ?? [];
        b.Priority = i.Priority;
        b.Notes = i.Notes;
        b.Status = i.Status;
        b.OwnerProfileId = i.OwnerUserId ?? (b.OwnerProfileId == Guid.Empty ? me : b.OwnerProfileId);
        b.ResponsibleProfileId = i.ResponsibleUserId ?? (b.ResponsibleProfileId == Guid.Empty ? me : b.ResponsibleProfileId);
    }

    static async Task SyncAsync(AppDbContext db, Bill bill, DateOnly today)
    {
        var paid = (await db.Payments.Where(p => p.ItemId == bill.Id && p.OccurrenceId != null).Select(p => p.OccurrenceId!.Value).ToListAsync()).ToHashSet();
        var (add, remove) = OccurrenceSync.Sync(bill, bill.Occurrences, paid, today, isNew: false);
        db.BillOccurrences.RemoveRange(remove);
        db.BillOccurrences.AddRange(add);
    }

    static async Task<DateOnly> Today(AppDbContext db) => AccountEndpoints.Today(await db.Settings.AsNoTracking().FirstOrDefaultAsync());

    public static BillDto ToDto(Bill b) => new(b.Id, b.Name, b.Category, b.AmountType, b.Amount,
        new RecurrenceDto(b.Frequency, b.StartDate, b.IntervalDays, b.EndDate), b.PaymentMethod, b.ReminderDaysBefore, b.Priority,
        b.Notes, b.Status, b.CreatedOn, b.CreatedByProfileId, b.OwnerProfileId, b.ResponsibleProfileId);

    public static OccurrenceDto ToDto(BillOccurrence o) => new(o.Id, o.BillId, o.DueDate, o.AmountDue, o.Estimated, o.IsException);

    public static PaymentDto ToDto(Payment p) => new(p.Id, p.ItemKind, p.ItemId, p.OccurrenceId, p.Amount, p.PaidOn, p.Method,
        p.PaidByProfileId, p.Note, p.RecordedAt);
}

public static class Profiles
{
    /// <summary>True when every given profile id belongs to the current account (nulls are ignored).</summary>
    public static async Task<bool> AllValid(AppDbContext db, params Guid?[] ids)
    {
        var wanted = ids.Where(i => i.HasValue).Select(i => i!.Value).Distinct().ToList();
        if (wanted.Count == 0) return true;
        return await db.Profiles.CountAsync(p => wanted.Contains(p.Id)) == wanted.Count;
    }
}
