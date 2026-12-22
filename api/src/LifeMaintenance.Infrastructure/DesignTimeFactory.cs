using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace LifeMaintenance.Infrastructure;

/// <summary>Lets `dotnet ef migrations add` build the model without running the API.
/// `dotnet ef database update` passes the real connection string via --connection.</summary>
public class DesignTimeFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=design_time")
            .UseSnakeCaseNamingConvention()
            .Options;
        return new AppDbContext(options, new NoAccount());
    }

    class NoAccount : IAccountContext
    {
        public Guid? AccountId => null;
    }
}
