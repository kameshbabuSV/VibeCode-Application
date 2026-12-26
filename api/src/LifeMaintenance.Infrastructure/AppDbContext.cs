using System.Linq.Expressions;
using System.Text.Json;
using LifeMaintenance.Core;
using LifeMaintenance.Core.Entities;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace LifeMaintenance.Infrastructure;

/// <summary>Which login the current request belongs to. Set once per request after the token is checked.</summary>
public interface IAccountContext
{
    Guid? AccountId { get; }
}

public class AppDbContext(DbContextOptions<AppDbContext> options, IAccountContext account) : DbContext(options), IDataProtectionKeyContext
{
    /// <summary>The API's encryption keys (they sign profile tokens). Kept in the database so a restart or a
    /// new server keeps everyone's opened profile; not account-scoped.</summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    /// <summary>Read by the query filters on every account-scoped table.</summary>
    public Guid? CurrentAccountId => account.AccountId;

    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<AccountSettings> Settings => Set<AccountSettings>();
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<Household> Households => Set<Household>();
    public DbSet<Bill> Bills => Set<Bill>();
    public DbSet<BillOccurrence> BillOccurrences => Set<BillOccurrence>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<FuelLog> FuelLogs => Set<FuelLog>();
    public DbSet<MaintenanceRecord> Maintenance => Set<MaintenanceRecord>();
    public DbSet<VehicleDocument> VehicleDocuments => Set<VehicleDocument>();
    public DbSet<SavingsGoal> SavingsGoals => Set<SavingsGoal>();
    public DbSet<SavingsTransaction> SavingsTransactions => Set<SavingsTransaction>();
    public DbSet<CustomReminder> CustomReminders => Set<CustomReminder>();
    public DbSet<Income> Incomes => Set<Income>();
    public DbSet<ReminderResolution> ReminderResolutions => Set<ReminderResolution>();
    public DbSet<UpiTransaction> UpiTransactions => Set<UpiTransaction>();
    public DbSet<MerchantMapping> MerchantMappings => Set<MerchantMapping>();
    public DbSet<UpiImportBatch> UpiImports => Set<UpiImportBatch>();
    public DbSet<Budget> Budgets => Set<Budget>();
    public DbSet<HouseholdDocument> Documents => Set<HouseholdDocument>();
    public DbSet<ActivityEntry> Activity => Set<ActivityEntry>();
    public DbSet<SettleEntry> SettleEntries => Set<SettleEntry>();
    public DbSet<PushDevice> PushDevices => Set<PushDevice>();
    public DbSet<ReminderLog> ReminderLogs => Set<ReminderLog>();
    public DbSet<ProfileCredential> ProfileCredentials => Set<ProfileCredential>();

    /// <summary>JSON settings for nested values stored in jsonb columns (enums spelled like the web app).</summary>
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new EnumTextJsonConverterFactory() },
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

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
        builder.Properties<string>().HaveMaxLength(2000);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        // Key XML can outgrow the 2000-character default for strings.
        b.Entity<DataProtectionKey>(e =>
        {
            e.Property(x => x.FriendlyName).HasMaxLength(200);
            e.Property(x => x.Xml).HasColumnType("text");
        });
        b.Entity<Account>(e =>
        {
            e.HasIndex(x => x.AuthUserId).IsUnique();
            e.Property(x => x.Email).HasMaxLength(320);
            e.HasOne(x => x.Settings).WithOne().HasForeignKey<AccountSettings>(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<AccountSettings>(e =>
        {
            e.HasKey(x => x.AccountId);
            e.Property(x => x.Channels).AsJson();
        });

        // Synced records: keyed by (account, the web app's id), and removed with their account.
        foreach (var type in b.Model.GetEntityTypes().Select(t => t.ClrType).Where(t => typeof(IRecord).IsAssignableFrom(t)).ToList())
        {
            var e = b.Entity(type);
            e.HasKey(nameof(IRecord.AccountId), nameof(IRecord.Id));
            e.Property(nameof(IRecord.Id)).HasMaxLength(200);
            e.HasOne(typeof(Account)).WithMany().HasForeignKey(nameof(IRecord.AccountId)).OnDelete(DeleteBehavior.Cascade);
        }

        b.Entity<Profile>(e => e.Property(x => x.Appearance).AsJson());
        b.Entity<Household>(e =>
        {
            e.HasIndex(x => x.AccountId).IsUnique(); // one household per login
            e.Property(x => x.Members).AsJson();
        });
        b.Entity<Bill>(e =>
        {
            e.Property(x => x.Recurrence).AsJson();
            e.Property(x => x.Loan).AsJson();
            e.Property(x => x.Card).AsJson();
            e.Property(x => x.PayeeUpiId).HasMaxLength(256);
        });
        b.Entity<HouseholdDocument>().Property(x => x.File).AsJson();
        b.Entity<SettleEntry>(e =>
        {
            e.HasIndex(x => new { x.AccountId, x.Date });
            e.Property(x => x.Receipt).AsJson();
            e.Property(x => x.Query).AsJson();
        });
        b.Entity<PushDevice>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.Endpoint).IsUnique();
            e.HasIndex(x => new { x.AccountId, x.ProfileId });
            e.HasOne<Account>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<ReminderLog>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.AccountId, x.ProfileId, x.Key }).IsUnique();
            e.HasOne<Account>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<ProfileCredential>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.CredentialId).IsUnique();
            e.HasIndex(x => new { x.AccountId, x.ProfileId });
            e.Property(x => x.DeviceName).HasMaxLength(80);
            // Deleting a profile (or the whole login) removes its devices.
            e.HasOne<Profile>().WithMany().HasForeignKey(x => new { x.AccountId, x.ProfileId }).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<ActivityEntry>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.AccountId, x.At });
            e.HasOne<Account>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<BillOccurrence>().HasIndex(x => new { x.AccountId, x.BillId });
        b.Entity<Subscription>().Property(x => x.PriceHistory).AsJson();
        b.Entity<Payment>(e =>
        {
            e.HasIndex(x => new { x.AccountId, x.ItemId });
            e.Property(x => x.Receipt).AsJson();
            e.Property(x => x.OwingQuery).AsJson();
        });
        b.Entity<FuelLog>(e =>
        {
            e.HasIndex(x => new { x.AccountId, x.VehicleId });
            e.Property(x => x.Litres).HasPrecision(12, 3);
        });
        b.Entity<MaintenanceRecord>().HasIndex(x => new { x.AccountId, x.VehicleId });
        b.Entity<VehicleDocument>().HasIndex(x => new { x.AccountId, x.VehicleId });
        b.Entity<SavingsTransaction>().HasIndex(x => new { x.AccountId, x.GoalId });
        b.Entity<Income>().HasIndex(x => new { x.AccountId, x.ReceivedOn });
        b.Entity<UpiTransaction>(e =>
        {
            e.HasIndex(x => new { x.AccountId, x.Date });
            e.Property(x => x.Time).HasMaxLength(8);
        });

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
        // Rows are stamped with the current account, so callers can't forget it (or forge another).
        foreach (var entry in ChangeTracker.Entries<IAccountScoped>().Where(e => e.State is EntityState.Added or EntityState.Modified))
        {
            if (CurrentAccountId is { } id) entry.Entity.AccountId = id;
        }
        return base.SaveChangesAsync(ct);
    }
}

public class EnumTextConverter<T>() : ValueConverter<T, string>(
    v => EnumText.Format(typeof(T), v!),
    s => (T)EnumText.Parse(typeof(T), s)) where T : struct, Enum;

static class JsonColumn
{
    /// <summary>Stores a nested value (a repeat rule, price history, receipt…) as a jsonb column.</summary>
    public static PropertyBuilder<T> AsJson<T>(this PropertyBuilder<T> p)
    {
        p.HasConversion(
            new ValueConverter<T, string>(
                v => JsonSerializer.Serialize(v, AppDbContext.Json),
                s => JsonSerializer.Deserialize<T>(s, AppDbContext.Json)!),
            new ValueComparer<T>(
                (a, c) => JsonSerializer.Serialize(a, AppDbContext.Json) == JsonSerializer.Serialize(c, AppDbContext.Json),
                v => JsonSerializer.Serialize(v, AppDbContext.Json).GetHashCode(),
                v => JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(v, AppDbContext.Json), AppDbContext.Json)!));
        p.HasColumnType("jsonb");
        return p;
    }
}
