using System.Linq.Expressions;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace LifeMaintenance.Infrastructure;

/// <summary>Which login the current request belongs to. Set once per request after the token is checked.</summary>
public interface IAccountContext
{
    Guid? AccountId { get; }
}

public class AppDbContext(DbContextOptions<AppDbContext> options, IAccountContext account) : DbContext(options)
{
    /// <summary>Read by the query filters on every account-scoped table.</summary>
    public Guid? CurrentAccountId => account.AccountId;

    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<Household> Households => Set<Household>();
    public DbSet<HouseholdMember> HouseholdMembers => Set<HouseholdMember>();
    public DbSet<AccountSettings> Settings => Set<AccountSettings>();
    public DbSet<Bill> Bills => Set<Bill>();
    public DbSet<BillOccurrence> BillOccurrences => Set<BillOccurrence>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<SubscriptionPrice> SubscriptionPrices => Set<SubscriptionPrice>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<FuelLog> FuelLogs => Set<FuelLog>();
    public DbSet<MaintenanceRecord> Maintenance => Set<MaintenanceRecord>();
    public DbSet<VehicleDocument> VehicleDocuments => Set<VehicleDocument>();
    public DbSet<SavingsGoal> SavingsGoals => Set<SavingsGoal>();
    public DbSet<SavingsTransaction> SavingsTransactions => Set<SavingsTransaction>();
    public DbSet<CustomReminder> CustomReminders => Set<CustomReminder>();
    public DbSet<ReminderResolution> ReminderResolutions => Set<ReminderResolution>();

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        // Enums are stored as readable text ("half-yearly"), not numbers.
        foreach (var type in typeof(Account).Assembly.GetTypes().Where(t => t.IsEnum))
        {
            var converter = typeof(EnumTextConverter<>).MakeGenericType(type);
            builder.Properties(type).HaveConversion(converter);
            builder.Properties(typeof(Nullable<>).MakeGenericType(type)).HaveConversion(converter);
        }
        builder.Properties<decimal>().HavePrecision(14, 2);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Account>(e =>
        {
            e.HasIndex(x => x.AuthUserId).IsUnique();
            e.HasMany(x => x.Profiles).WithOne().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Settings).WithOne().HasForeignKey<AccountSettings>(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Household).WithOne().HasForeignKey<Household>(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<AccountSettings>().HasKey(x => x.AccountId);
        b.Entity<Household>().HasMany(x => x.Members).WithOne().HasForeignKey(x => x.HouseholdId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<HouseholdMember>(e =>
        {
            e.HasKey(x => new { x.HouseholdId, x.ProfileId });
            e.HasOne<Profile>().WithMany().HasForeignKey(x => x.ProfileId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<Bill>().HasMany(x => x.Occurrences).WithOne().HasForeignKey(x => x.BillId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<BillOccurrence>().HasIndex(x => new { x.BillId, x.DueDate }).IsUnique();
        b.Entity<Subscription>().HasMany(x => x.PriceHistory).WithOne().HasForeignKey(x => x.SubscriptionId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Payment>().HasIndex(x => new { x.AccountId, x.ItemId });
        b.Entity<FuelLog>().HasOne<Vehicle>().WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<MaintenanceRecord>().HasOne<Vehicle>().WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<VehicleDocument>().HasOne<Vehicle>().WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<SavingsTransaction>().HasOne<SavingsGoal>().WithMany().HasForeignKey(x => x.GoalId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<ReminderResolution>().HasKey(x => new { x.AccountId, x.ReminderKey });

        foreach (var t in new[] { typeof(Bill), typeof(Subscription), typeof(Vehicle), typeof(SavingsGoal) })
        {
            // Every account-scoped row hangs off its account, so deleting a login removes its data.
            b.Entity(t).HasOne(typeof(Account)).WithMany().HasForeignKey(nameof(IAccountScoped.AccountId)).OnDelete(DeleteBehavior.Cascade);
        }
        foreach (var t in new[] { typeof(Payment), typeof(CustomReminder), typeof(ReminderResolution) })
            b.Entity(t).HasOne(typeof(Account)).WithMany().HasForeignKey(nameof(IAccountScoped.AccountId)).OnDelete(DeleteBehavior.Cascade);

        // Tenant isolation: rows of other logins are invisible to every query.
        foreach (var entity in b.Model.GetEntityTypes().Where(t => typeof(IAccountScoped).IsAssignableFrom(t.ClrType)))
        {
            var p = Expression.Parameter(entity.ClrType, "x");
            var body = Expression.Equal(
                Expression.Convert(Expression.Property(p, nameof(IAccountScoped.AccountId)), typeof(Guid?)),
                Expression.Property(Expression.Constant(this), nameof(CurrentAccountId)));
            b.Entity(entity.ClrType).HasQueryFilter(Expression.Lambda(body, p));
        }
    }

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        // New rows are stamped with the current account, so callers can't forget it (or forge another).
        foreach (var entry in ChangeTracker.Entries<IAccountScoped>().Where(e => e.State == EntityState.Added))
        {
            if (CurrentAccountId is { } id) entry.Entity.AccountId = id;
        }
        return base.SaveChangesAsync(ct);
    }
}

public class EnumTextConverter<T>() : ValueConverter<T, string>(
    v => EnumText.Format(typeof(T), v!),
    s => (T)EnumText.Parse(typeof(T), s)) where T : struct, Enum;
