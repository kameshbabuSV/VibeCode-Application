using LifeMaintenance.Api;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Endpoints;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

// Connection string comes from user-secrets locally (never appsettings/Git):
//   dotnet user-secrets set "ConnectionStrings:Default" "<Supabase session pooler string>"
var connectionString = builder.Configuration.GetConnectionString("Default");
// The password can be kept as its own secret ("Database:Password") so the rest of
// the connection string can be set without ever handling it.
if (!string.IsNullOrEmpty(connectionString) && builder.Configuration["Database:Password"] is { Length: > 0 } dbPassword)
{
    connectionString = new Npgsql.NpgsqlConnectionStringBuilder(connectionString) { Password = dbPassword }.ConnectionString;
}

builder.Services.AddScoped<CurrentAccount>();
builder.Services.AddScoped<IAccountContext>(sp => sp.GetRequiredService<CurrentAccount>());
builder.Services.AddDbContext<AppDbContext>(o =>
{
    if (!string.IsNullOrEmpty(connectionString)) o.UseNpgsql(connectionString).UseSnakeCaseNamingConvention();
});

builder.Services.AddSupabaseAuth(builder.Configuration);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new EnumTextJsonConverterFactory()));
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();

var webOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173", "http://localhost:4173"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(webOrigins)
    .AllowAnyMethod()
    .WithHeaders("Authorization", "Content-Type", CurrentAccountMiddleware.ProfileHeader)));

var app = builder.Build();

// Development convenience: create/upgrade the tables on start-up, so the database
// password only ever lives in user-secrets (no `dotnet ef database update --connection ...`).
if (!string.IsNullOrEmpty(connectionString) && app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
}

app.UseExceptionHandler();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference(); // API docs at /scalar/v1
}
app.UseCors();
app.UseAuthentication();
app.UseMiddleware<CurrentAccountMiddleware>();
app.UseAuthorization();

app.MapGet("/api/health", async (AppDbContext db) =>
{
    var database = !string.IsNullOrEmpty(connectionString) && await db.Database.CanConnectAsync();
    return Results.Ok(new { status = "ok", database });
}).WithTags("Health");

app.MapAccountEndpoints();
app.MapBillEndpoints();
app.MapSubscriptionEndpoints();

app.Run();

public partial class Program;
