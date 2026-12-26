using LifeMaintenance.Core;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Endpoints;
using LifeMaintenance.Api.Reminders;
using LifeMaintenance.Api.Storage;
using LifeMaintenance.Infrastructure;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Scalar.AspNetCore;

// One-off: make the key pair for phone notifications. Run once, keep the output in user-secrets / Render.
if (args.Contains("--generate-vapid-keys"))
{
    var keys = WebPush.VapidHelper.GenerateVapidKeys();
    Console.WriteLine($"Reminders__PushPublicKey={keys.PublicKey}");
    Console.WriteLine($"Reminders__PushPrivateKey={keys.PrivateKey}");
    return;
}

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

// Hosts such as Render pass the port to listen on in PORT.
if (Environment.GetEnvironmentVariable("PORT") is { Length: > 0 } port)
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

builder.Services.AddScoped<CurrentAccount>();
// The app was called LivSync when these keys were made. The name is part of how profile tokens are
// encrypted, so it stays: changing it would sign every device out of its profile.
var dataProtection = builder.Services.AddDataProtection().SetApplicationName("LivSync");
// With a database, the encryption keys behind profile tokens live there, so a restart,
// a redeploy or a sleeping free-tier server doesn't ask everyone for their PIN again.
if (!string.IsNullOrEmpty(connectionString)) dataProtection.PersistKeysToDbContext<AppDbContext>();
builder.Services.AddSingleton<ProfileTokens>();
builder.Services.AddScoped<IAccountContext>(sp => sp.GetRequiredService<CurrentAccount>());
builder.Services.AddDbContext<AppDbContext>(o =>
{
    if (!string.IsNullOrEmpty(connectionString)) o.UseNpgsql(connectionString).UseSnakeCaseNamingConvention();
});

builder.Services.AddSupabaseAuth(builder.Configuration);
builder.Services.AddSingleton(builder.Configuration.GetSection("Supabase").Get<SupabaseOptions>() ?? new SupabaseOptions());
builder.Services.AddHttpClient<ReceiptStorage>();
builder.Services.AddHttpClient<SupabaseAdmin>();

// Reminders: phone notifications (Web Push) and email (Resend), sent by a job the API runs every few minutes.
builder.Services.AddSingleton(builder.Configuration.GetSection("Reminders").Get<ReminderOptions>() ?? new ReminderOptions());
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IPushSender, WebPushSender>();
builder.Services.AddHttpClient<IEmailSender, ResendEmailSender>();
builder.Services.AddSingleton<ReminderJob>();
builder.Services.AddHostedService<ReminderScheduler>();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new EnumTextJsonConverterFactory());
    // Optional fields are left out rather than sent as null, matching the web app's types.
    o.SerializerOptions.DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
});
builder.Services.AddProblemDetails();
builder.Services.AddRateLimits(builder.Configuration);
builder.Services.AddOpenApi();

// Allowed web origins: a JSON array in appsettings, or one comma-separated value from the
// environment on a host (Cors__Origins=https://kleanaspect-web.onrender.com,https://kleanaspect.app).
var webOrigins = (builder.Configuration["Cors:Origins"] is { Length: > 0 } originList
        ? originList.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        : builder.Configuration.GetSection("Cors:Origins").Get<string[]>())
    ?.Select(o => o.TrimEnd('/')).ToArray()
    ?? ["http://localhost:5173", "http://localhost:4173"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(webOrigins)
    .AllowAnyMethod()
    .WithHeaders("Authorization", "Content-Type", ProfileTokens.Header)));

builder.Services.AddSingleton(sp => new WebAuthn(webOrigins, sp.GetRequiredService<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>()));

var app = builder.Build();

// Development convenience: create/upgrade the tables on start-up, so the database
// password only ever lives in user-secrets (no `dotnet ef database update --connection ...`).
if (!string.IsNullOrEmpty(connectionString) && app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
}

// Create the private receipts bucket if storage is configured (no-op otherwise).
using (var scope = app.Services.CreateScope())
{
    try { await scope.ServiceProvider.GetRequiredService<ReceiptStorage>().EnsureBucketAsync(); }
    catch (Exception e) { app.Logger.LogWarning(e, "Receipt storage check failed"); }
}

app.UseForwardedHeaders(); // the visitor's real address behind Render's proxy, for the rate limits
app.UseExceptionHandler();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference(); // API docs at /scalar/v1
}
app.UseCors();
app.UseAuthentication();
app.UseRateLimiter(); // after sign-in is read, so limits are per user
app.UseMiddleware<CurrentAccountMiddleware>();
app.UseAuthorization();

app.MapGet("/api/health", async (AppDbContext db) =>
{
    var database = !string.IsNullOrEmpty(connectionString) && await db.Database.CanConnectAsync();
    return Results.Ok(new { status = "ok", database, receipts = app.Services.GetRequiredService<SupabaseOptions>().SecretKey is { Length: > 0 } });
}).WithTags("Health");

app.MapProfileEndpoints();
app.MapBiometricEndpoints();
app.MapDataEndpoints();
app.MapReceiptEndpoints();
app.MapAccountEndpoints();
app.MapReminderEndpoints();

app.Run();

public partial class Program;
