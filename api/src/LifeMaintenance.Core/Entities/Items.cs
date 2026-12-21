namespace LifeMaintenance.Core.Entities;

/// <summary>
/// Owner = whose item it is (can delete / transfer it); Responsible = who pays or handles it.
/// Everything on a login is visible to every profile; there are no private records.
/// </summary>
public abstract class OwnedItem : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid CreatedByProfileId { get; set; }
    public Guid OwnerProfileId { get; set; }
    public Guid ResponsibleProfileId { get; set; }
}

public class Bill : OwnedItem
{
    public string Name { get; set; } = "";
    public BillCategory Category { get; set; }
    public AmountType AmountType { get; set; }
    /// <summary>Fixed amount, or the expected amount for variable bills.</summary>
    public decimal Amount { get; set; }
    public Frequency Frequency { get; set; }
    public DateOnly StartDate { get; set; }
    public int? IntervalDays { get; set; }
    public DateOnly? EndDate { get; set; }
    public PaymentMethod? PaymentMethod { get; set; }
    public int[] ReminderDaysBefore { get; set; } = [];
    public Priority Priority { get; set; } = Priority.Normal;
    public string? Notes { get; set; }
    public BillStatus Status { get; set; } = BillStatus.Active;
    public DateOnly CreatedOn { get; set; }

    public List<BillOccurrence> Occurrences { get; set; } = [];
}

/// <summary>A single billing period. Changes to one occurrence don't touch the others.</summary>
public class BillOccurrence : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid BillId { get; set; }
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
    public string? Notes { get; set; }
    public DateOnly CreatedOn { get; set; }
    public List<SubscriptionPrice> PriceHistory { get; set; } = [];
}

public class SubscriptionPrice
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SubscriptionId { get; set; }
    public DateOnly EffectiveOn { get; set; }
    public decimal Price { get; set; }
}

/// <summary>Append-only payment event. Never edited in place.</summary>
public class Payment : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public PaymentItemKind ItemKind { get; set; }
    public Guid ItemId { get; set; }
    public Guid? OccurrenceId { get; set; }
    public decimal Amount { get; set; }
    public DateOnly PaidOn { get; set; }
    public PaymentMethod? Method { get; set; }
    public Guid PaidByProfileId { get; set; }
    public string? Note { get; set; }
    public DateTimeOffset RecordedAt { get; set; } = DateTimeOffset.UtcNow;
}

public class Vehicle : OwnedItem
{
    public string Name { get; set; } = "";
    public VehicleType Type { get; set; }
    public string Registration { get; set; } = "";
    public string MakeModel { get; set; } = "";
    public DateOnly PurchaseDate { get; set; }
    public FuelType FuelType { get; set; }
    public int Odometer { get; set; }
}

public class FuelLog : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid VehicleId { get; set; }
    public DateOnly Date { get; set; }
    public decimal Litres { get; set; }
    public decimal TotalCost { get; set; }
    public int Odometer { get; set; }
    public string? Station { get; set; }
    public bool FullTank { get; set; }
    public Guid? PaidByProfileId { get; set; }
}

public class MaintenanceRecord : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid VehicleId { get; set; }
    public MaintenanceType Type { get; set; }
    public string Title { get; set; } = "";
    public DateOnly Date { get; set; }
    public int Odometer { get; set; }
    public decimal Cost { get; set; }
    public string? ServiceCentre { get; set; }
    public string? Notes { get; set; }
    public DateOnly? NextDueDate { get; set; }
    public int? NextDueOdometer { get; set; }
    public Guid? PaidByProfileId { get; set; }
}

public class VehicleDocument : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid VehicleId { get; set; }
    public VehicleDocumentType Type { get; set; }
    public string Label { get; set; } = "";
    public DateOnly ExpiresOn { get; set; }
    public string? Reference { get; set; }
    /// <summary>Path of the uploaded file in Supabase Storage, once uploads exist.</summary>
    public string? FilePath { get; set; }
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

public class SavingsTransaction : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Guid GoalId { get; set; }
    public SavingsTransactionType Type { get; set; }
    public decimal Amount { get; set; }
    public DateOnly Date { get; set; }
    public Guid ByProfileId { get; set; }
    public string? Note { get; set; }
}

public class CustomReminder : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public string Title { get; set; } = "";
    public DateOnly Date { get; set; }
    public string? Notes { get; set; }
    public Guid OwnerProfileId { get; set; }
}

/// <summary>Completed / dismissed state for a derived reminder (keyed by the reminder's id string).</summary>
public class ReminderResolution : IAccountScoped
{
    public Guid AccountId { get; set; }
    public string ReminderKey { get; set; } = "";
    public ReminderResolutionKind Resolution { get; set; }
}
