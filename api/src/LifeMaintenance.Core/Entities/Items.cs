namespace LifeMaintenance.Core.Entities;

/// <summary>
/// Owner = whose item it is (can delete / transfer it); Responsible = who pays or handles it.
/// Everything on a login is visible to every profile; there are no private records.
/// </summary>
public abstract class OwnedItem : Record
{
    public string CreatedByUserId { get; set; } = "";
    public string OwnerUserId { get; set; } = "";
    public string ResponsibleUserId { get; set; } = "";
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
    public BillStatus Status { get; set; } = BillStatus.Active;
    public DateOnly CreatedOn { get; set; }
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
}

public class CustomReminder : Record
{
    public string Title { get; set; } = "";
    public DateOnly Date { get; set; }
    public string? Notes { get; set; }
    public string OwnerUserId { get; set; } = "";
}

/// <summary>Completed / dismissed state for a derived reminder. Id is the reminder's key, e.g. "bill:b_rent_2026-12-05".</summary>
public class ReminderResolution : Record
{
    public ReminderResolutionKind Resolution { get; set; }
}

// ---- UPI payments

public class UpiTransaction : Record
{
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
