namespace LifeMaintenance.Core.Entities;

/// <summary>
/// Owner = whose item it is (can delete / transfer it); Responsible = who pays or handles it.
/// Everything on a login is visible to every profile; there are no private records.
/// </summary>
public abstract class OwnedItem : Record, IPrivatable
{
    public string CreatedByUserId { get; set; } = "";
    public string OwnerUserId { get; set; } = "";
    public string ResponsibleUserId { get; set; } = "";
    public bool IsPrivate { get; set; }
    string IPrivatable.PrivateTo => OwnerUserId;
}

/// <summary>A record its owner can mark private: then only that profile sees it (the admin included).</summary>
public interface IPrivatable : IRecord
{
    bool IsPrivate { get; }
    /// <summary>The profile that sees a private record.</summary>
    string PrivateTo { get; }
}

public class Bill : OwnedItem
{
    public string Name { get; set; } = "";
    public BillCategory Category { get; set; }
    public AmountType AmountType { get; set; }
    /// <summary>Fixed amount, or the expected amount for variable bills.</summary>
    public decimal Amount { get; set; }
    public RecurrenceRule Recurrence { get; set; } = new();
    public PaymentMethod? PaymentMethod { get; set; }
    public int[] ReminderDaysBefore { get; set; } = [];
    public Priority Priority { get; set; } = Priority.Normal;
    public string? Notes { get; set; }
    /// <summary>"HH:mm" in the household's time zone. Null: the household's reminder time.</summary>
    public string? ReminderTime { get; set; }
    public BillStatus Status { get; set; } = BillStatus.Active;
    public DateOnly CreatedOn { get; set; }
    /// <summary>Optional: the payee's UPI ID, so "Pay" can open a UPI app with the amount filled in.</summary>
    public string? PayeeUpiId { get; set; }
    /// <summary>Loan / EMI bills: what was borrowed, so the app can show what's left.</summary>
    public LoanDetails? Loan { get; set; }
    /// <summary>Credit card bills: card details for the statement view.</summary>
    public CardDetails? Card { get; set; }
}

public class LoanDetails
{
    public decimal Principal { get; set; }
    /// <summary>Yearly interest rate in percent, e.g. 8.5.</summary>
    public decimal AnnualRate { get; set; }
    public int TenureMonths { get; set; }
    /// <summary>EMIs already paid before the bill was added to the app.</summary>
    public int PaidBefore { get; set; }
    public string? Lender { get; set; }
}

public class CardDetails
{
    public string? Last4 { get; set; }
    public decimal? CreditLimit { get; set; }
    public string? Issuer { get; set; }
}

public class RecurrenceRule
{
    public Frequency Frequency { get; set; }
    /// <summary>First due date; for monthly-style rules, its day-of-month is the anchor.</summary>
    public DateOnly StartDate { get; set; }
    /// <summary>Only for frequency "custom": repeat every N days.</summary>
    public int? IntervalDays { get; set; }
    public DateOnly? EndDate { get; set; }
}

/// <summary>A single billing period. Changes to one occurrence don't touch the others.</summary>
public class BillOccurrence : Record
{
    public string BillId { get; set; } = "";
    public DateOnly DueDate { get; set; }
    public decimal AmountDue { get; set; }
    public bool Estimated { get; set; }
    public bool IsException { get; set; }
    /// <summary>Credit card statements: the minimum amount due (the statement total is AmountDue).</summary>
    public decimal? MinimumDue { get; set; }
}

public class Subscription : OwnedItem
{
    public string Name { get; set; } = "";
    public SubscriptionCategory Category { get; set; }
    public decimal Price { get; set; }
    public BillingCycle BillingCycle { get; set; }
    public DateOnly NextRenewalDate { get; set; }
    public PaymentMethod? PaymentMethod { get; set; }
    public AutoRenew AutoRenew { get; set; } = AutoRenew.Unknown;
    public SubscriptionStatus Status { get; set; } = SubscriptionStatus.Active;
    public DateOnly? TrialEndsOn { get; set; }
    public int[] ReminderDaysBefore { get; set; } = [];
    public List<PricePoint> PriceHistory { get; set; } = [];
    /// <summary>"HH:mm" in the household's time zone. Null: the household's reminder time.</summary>
    public string? ReminderTime { get; set; }
    public string? Notes { get; set; }
    public DateOnly CreatedOn { get; set; }
}

public class PricePoint
{
    public DateOnly EffectiveOn { get; set; }
    public decimal Price { get; set; }
}

/// <summary>Append-only payment event. Never edited in place (only its receipt can be attached later).</summary>
public class Payment : Record
{
    public PaymentItemKind ItemKind { get; set; }
    public string ItemId { get; set; } = "";
    public string? OccurrenceId { get; set; }
    public decimal Amount { get; set; }
    public DateOnly PaidOn { get; set; }
    public PaymentMethod? Method { get; set; }
    public string PaidByUserId { get; set; } = "";
    public string? Note { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
    public ReceiptFile? Receipt { get; set; }
    /// <summary>The member who owes the payer for this payment (Settle up). Null: the payer's own payment.</summary>
    public string? OnBehalfOfUserId { get; set; }
    /// <summary>Set when the member who owes says the debt is wrong; it stops counting until cleared.</summary>
    public OwingQuery? OwingQuery { get; set; }
}

/// <summary>"This isn't right": raised by the member who owes, cleared by fixing or confirming the entry.</summary>
public class OwingQuery
{
    public string ByUserId { get; set; } = "";
    public string Reason { get; set; } = "";
    public DateTimeOffset At { get; set; }
}

/// <summary>
/// One Settle up line. Either way round it means "<see cref="ForUserId"/> owes <see cref="PaidByUserId"/> the amount":
/// an expense (A paid for something B is responsible for) or a settlement (B paid A back, which cancels B's debt).
/// </summary>
public class SettleEntry : Record
{
    public SettleKind Kind { get; set; }
    public string? Title { get; set; }
    public decimal Amount { get; set; }
    public DateOnly Date { get; set; }
    public string PaidByUserId { get; set; } = "";
    public string ForUserId { get; set; } = "";
    public PaymentMethod? Method { get; set; }
    public string? Note { get; set; }
    public ReceiptFile? Receipt { get; set; }
    public string CreatedByUserId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public OwingQuery? Query { get; set; }
    /// <summary>The imported UPI payment this entry was made from, if any (so it isn't added twice).</summary>
    public string? UpiTransactionId { get; set; }
}

/// <summary>A receipt in private Supabase Storage.</summary>
public class ReceiptFile
{
    public string Path { get; set; } = "";
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "";
    public long Size { get; set; }
}

public class Vehicle : OwnedItem
{
    public string Name { get; set; } = "";
    public VehicleType Type { get; set; }
    public string Registration { get; set; } = "";
    public string MakeModel { get; set; } = "";
    public DateOnly PurchaseDate { get; set; }
    public FuelType FuelType { get; set; }
    public decimal Odometer { get; set; }
}

public class FuelLog : Record
{
    public string VehicleId { get; set; } = "";
    public DateOnly Date { get; set; }
    public decimal Litres { get; set; }
    public decimal TotalCost { get; set; }
    public decimal Odometer { get; set; }
    public string? Station { get; set; }
    public bool FullTank { get; set; }
    public string? PaidByUserId { get; set; }
}

public class MaintenanceRecord : Record
{
    public string VehicleId { get; set; } = "";
    public MaintenanceType Type { get; set; }
    public string Title { get; set; } = "";
    public DateOnly Date { get; set; }
    public decimal Odometer { get; set; }
    public decimal Cost { get; set; }
    public string? ServiceCentre { get; set; }
    public string? Notes { get; set; }
    public DateOnly? NextDueDate { get; set; }
    public decimal? NextDueOdometer { get; set; }
    public string? PaidByUserId { get; set; }
}

public class VehicleDocument : Record
{
    public string VehicleId { get; set; } = "";
    public VehicleDocumentType Type { get; set; }
    public string Label { get; set; } = "";
    public DateOnly ExpiresOn { get; set; }
    public string? Reference { get; set; }
}

public class SavingsGoal : OwnedItem
{
    public string Name { get; set; } = "";
    public SavingsGoalKind Kind { get; set; }
    /// <summary>0 means no target (allowed for SIPs).</summary>
    public decimal TargetAmount { get; set; }
    public decimal PlannedMonthly { get; set; }
    public int ContributionDay { get; set; } = 1;
    public DateOnly? TargetDate { get; set; }
    public SavingsGoalStatus Status { get; set; } = SavingsGoalStatus.Active;
    public DateOnly CreatedOn { get; set; }
    public bool? AutoDebit { get; set; }
    public string? Folio { get; set; }
    /// <summary>Null means monthly. PlannedMonthly is then the instalment per this frequency (see SipSchedule).</summary>
    public SipFrequency? Frequency { get; set; }
    /// <summary>First instalment; null means CreatedOn.</summary>
    public DateOnly? StartDate { get; set; }
    /// <summary>Auto-debit SIPs: instalments up to this date were recorded automatically by the app.</summary>
    public DateOnly? RecordedThrough { get; set; }
    /// <summary>"HH:mm" in the household's time zone. Null: the household's reminder time.</summary>
    public string? ReminderTime { get; set; }
    public decimal? CurrentValue { get; set; }
    public DateOnly? ValueUpdatedOn { get; set; }
}

public class SavingsTransaction : Record
{
    public string GoalId { get; set; } = "";
    public SavingsTransactionType Type { get; set; }
    public decimal Amount { get; set; }
    public DateOnly Date { get; set; }
    public string ByUserId { get; set; } = "";
    public string? Note { get; set; }
    /// <summary>Auto: recorded by itself for an auto-debit SIP. TopUp: extra money, not the scheduled instalment. Null: entered by hand.</summary>
    public SavingsEntrySource? Source { get; set; }
}

/// <summary>Money received besides salaries: a bonus, rent from a tenant, interest, freelance work…</summary>
public class Income : Record, IPrivatable
{
    public string Source { get; set; } = "";
    public IncomeKind Kind { get; set; }
    public decimal Amount { get; set; }
    /// <summary>When it came in; for a monthly income, the first month it counts.</summary>
    public DateOnly ReceivedOn { get; set; }
    /// <summary>The profile whose money it is.</summary>
    public string ReceivedByUserId { get; set; } = "";
    /// <summary>Comes every month (rent, a retainer) and counts each month from ReceivedOn until EndedOn.</summary>
    public bool RepeatsMonthly { get; set; }
    /// <summary>A monthly income stopped: the last month it counts.</summary>
    public DateOnly? EndedOn { get; set; }
    public string? Notes { get; set; }
    public string OwnerUserId { get; set; } = "";
    public bool IsPrivate { get; set; }
    string IPrivatable.PrivateTo => OwnerUserId;
    public DateOnly CreatedOn { get; set; }
}

public class CustomReminder : Record, IPrivatable
{
    public string Title { get; set; } = "";
    public DateOnly Date { get; set; }
    /// <summary>"HH:mm" in the household's time zone. Null: the household's reminder time.</summary>
    public string? ReminderTime { get; set; }
    public string? Notes { get; set; }
    public string OwnerUserId { get; set; } = "";
    public bool IsPrivate { get; set; }
    string IPrivatable.PrivateTo => OwnerUserId;
}

/// <summary>Completed / dismissed state for a derived reminder. Id is the reminder's key, e.g. "bill:b_rent_2026-12-05".</summary>
public class ReminderResolution : Record
{
    public ReminderResolutionKind Resolution { get; set; }
}

// ---- UPI payments

public class UpiTransaction : Record, IPrivatable
{
    public bool IsPrivate { get; set; }
    string IPrivatable.PrivateTo => PaidByUserId;
    public DateOnly Date { get; set; }
    public string? Time { get; set; }
    /// <summary>The statement's original narration, never altered.</summary>
    public string MerchantRaw { get; set; } = "";
    public string MerchantNormalised { get; set; } = "";
    public string? UpiReference { get; set; }
    public string? AccountLabel { get; set; }
    public decimal Amount { get; set; }
    public Direction Direction { get; set; }
    public UpiCategory Category { get; set; }
    public CategorySource CategorySource { get; set; }
    public string? CategoryReason { get; set; }
    public ReviewStatus ReviewStatus { get; set; }
    public string? ImportBatchId { get; set; }
    public UpiSourceType SourceType { get; set; }
    public string PaidByUserId { get; set; } = "";
    public string? Note { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>The bill or subscription payment this UPI payment was matched to.</summary>
    public string? LinkedPaymentId { get; set; }
    /// <summary>The user said it isn't a bill or subscription payment (stop suggesting matches).</summary>
    public bool MatchDismissed { get; set; }
}

/// <summary>A monthly spending limit for one UPI category, or for all spending when Category is null.</summary>
public class Budget : Record
{
    public UpiCategory? Category { get; set; }
    public decimal MonthlyLimit { get; set; }
    public string CreatedByUserId { get; set; } = "";
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>A household document with an optional expiry: passport, insurance policy, warranty, lease…</summary>
public class HouseholdDocument : Record, IPrivatable
{
    public string Title { get; set; } = "";
    public DocumentKind Kind { get; set; }
    public string? Number { get; set; }
    /// <summary>Whose document it is (a profile), if it belongs to one person.</summary>
    public string? HolderUserId { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? ExpiresOn { get; set; }
    public int[] ReminderDaysBefore { get; set; } = [];
    public string? Notes { get; set; }
    public ReceiptFile? File { get; set; }
    /// <summary>"HH:mm" in the household's time zone. Null: the household's reminder time.</summary>
    public string? ReminderTime { get; set; }
    public string OwnerUserId { get; set; } = "";
    public bool IsPrivate { get; set; }
    string IPrivatable.PrivateTo => OwnerUserId;
    public DateOnly CreatedOn { get; set; }
}

/// <summary>One line of the household's activity history ("Lekhaa paid Rent"). Written by the server.</summary>
public class ActivityEntry : IAccountScoped
{
    public long Id { get; set; }
    [System.Text.Json.Serialization.JsonIgnore] public Guid AccountId { get; set; }
    public DateTimeOffset At { get; set; }
    public string ProfileId { get; set; } = "";
    /// <summary>added, updated, deleted, paid, imported…</summary>
    public string Action { get; set; } = "";
    /// <summary>The collection, e.g. "bills".</summary>
    public string Collection { get; set; } = "";
    public string RecordId { get; set; } = "";
    public string Label { get; set; } = "";
    /// <summary>The money involved, if any (a payment, a fuel fill, an import's row count for "imported").</summary>
    public decimal? Amount { get; set; }
    /// <summary>Set for private records: only this profile sees the entry.</summary>
    [System.Text.Json.Serialization.JsonIgnore] public string? PrivateTo { get; set; }
}

/// <summary>A remembered merchant → category rule, shared by the household.</summary>
public class MerchantMapping : Record
{
    public string MerchantKey { get; set; } = "";
    public UpiCategory Category { get; set; }
    public bool IsActive { get; set; } = true;
    public string CreatedByUserId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public class UpiImportBatch : Record
{
    public string FileName { get; set; } = "";
    public DateTimeOffset ImportedAt { get; set; }
    public string ImportedByUserId { get; set; } = "";
    public int RowCount { get; set; }
}
