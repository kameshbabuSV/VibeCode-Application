using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Fido2NetLib;
using Fido2NetLib.Objects;
using LifeMaintenance.Api.Auth;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Endpoints;

// Fingerprint / face unlock for profiles (WebAuthn). Someone who has opened their profile with the PIN can
// turn it on for the device they're using; after that, the profile screen on that device can open the
// profile with the device's own check instead of the PIN. The PIN always keeps working.
//
// Phones accept any fingerprint saved on them, not one particular person's, so this is set up per profile
// per device: on a shared phone the others keep using their PIN.

/// <summary>A device in Settings. <see cref="CredentialId"/> (public, base64url) lets a phone recognise a key it got from a backup.</summary>
public record BiometricDevice(Guid Id, string DeviceName, DateTimeOffset CreatedAt, DateTimeOffset? LastUsedAt, string CredentialId);

/// <summary>Options for the browser's navigator.credentials call, and a sealed copy to send back with its answer.</summary>
public record BiometricChallenge(JsonElement Options, string State);

public record BiometricRegistration(string State, AuthenticatorAttestationRawResponse Response, string? DeviceName);

public record BiometricRegistered(Guid Id, string CredentialId);

public record BiometricAssertion(string State, AuthenticatorAssertionRawResponse Response);

/// <summary>
/// Builds the WebAuthn checker for the web page that made the request. The browser ties each credential to
/// the site's address, so localhost, the Render address and a custom domain each get their own.
/// </summary>
public class WebAuthn(string[] webOrigins, IDataProtectionProvider protection)
{
    public const string RpName = "KleanAspect";
    /// <summary>How long the person has to touch the sensor after asking.</summary>
    public static readonly TimeSpan ChallengeLifetime = TimeSpan.FromMinutes(5);
    public const int MaxDevicesPerProfile = 10;

    readonly ITimeLimitedDataProtector _state = protection.CreateProtector("LifeMaintenance.WebAuthn.v1").ToTimeLimitedDataProtector();

    /// <summary>The calling page's origin, if it's one of ours.</summary>
    public string? OriginOf(HttpContext http)
    {
        var origin = http.Request.Headers.Origin.ToString().TrimEnd('/');
        return webOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase) ? origin : null;
    }

    public static IFido2 For(string origin) => new Fido2(new Fido2Configuration
    {
        ServerDomain = new Uri(origin).Host,
        ServerName = RpName,
        Origins = new HashSet<string>([origin]),
        TimestampDriftTolerance = 300_000,
    });

    record Sealed(string Kind, Guid AccountId, string ProfileId, string Origin, string Options);

    public string Seal(string kind, Guid accountId, string profileId, string origin, string optionsJson) =>
        _state.Protect(JsonSerializer.Serialize(new Sealed(kind, accountId, profileId, origin, optionsJson)), ChallengeLifetime);

    /// <summary>The origin and options sealed earlier, if the state is genuine, unexpired and for this kind, login and profile.</summary>
    public (string Origin, string Options)? Open(string? state, string kind, Guid accountId, string profileId)
    {
        if (string.IsNullOrEmpty(state)) return null;
        try
        {
            var s = JsonSerializer.Deserialize<Sealed>(_state.Unprotect(state));
            return s is not null && s.Kind == kind && s.AccountId == accountId && s.ProfileId == profileId ? (s.Origin, s.Options) : null;
        }
        catch (Exception e) when (e is CryptographicException or JsonException)
        {
            return null;
        }
    }

    /// <summary>The WebAuthn user handle: stable per profile, and says nothing about the person.</summary>
    public static byte[] UserHandle(Guid accountId, string profileId) => SHA256.HashData(Encoding.UTF8.GetBytes($"{accountId:N}|{profileId}"));
}

public static class BiometricEndpoints
{
    static IResult Error(int status, string code, string message) => ProfileEndpoints.Error(status, code, message);

    static IResult NotYours() => Error(403, "not-yours", "Open your own profile with its PIN first.");

    static IResult BadOrigin() => Error(400, "bad-origin", "Fingerprint unlock isn't available on this address.");

    static IResult Expired() => Error(400, "expired", "That took too long. Try again.");

    static JsonElement Json(string json) => JsonDocument.Parse(json).RootElement.Clone();

    public static void MapBiometricEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/profiles").RequireAuthorization().WithTags("Biometric unlock");

        // ---------------------------------------------------------------- Turning it on and off (inside your own profile)

        api.MapGet("/{id}/biometrics", async (string id, AppDbContext db, CurrentAccount current) =>
        {
            if (current.ProfileId != id) return NotYours();
            var rows = await db.ProfileCredentials.AsNoTracking().Where(c => c.ProfileId == id).OrderBy(c => c.CreatedAt).ToListAsync();
            return Results.Ok(rows.Select(c => new BiometricDevice(c.Id, c.DeviceName, c.CreatedAt, c.LastUsedAt, System.Buffers.Text.Base64Url.EncodeToString(c.CredentialId))));
        }).WithSummary("Devices that can open your profile with a fingerprint or face");

        api.MapPost("/{id}/biometrics/options", async (string id, HttpContext http, AppDbContext db, CurrentAccount current, WebAuthn webAuthn) =>
        {
            var accountId = current.RequireAccount();
            if (current.ProfileId != id) return NotYours();
            if (webAuthn.OriginOf(http) is not { } origin) return BadOrigin();
            var profile = await db.Profiles.AsNoTracking().SingleAsync(p => p.Id == id);
            var existing = await db.ProfileCredentials.AsNoTracking().Where(c => c.ProfileId == id).Select(c => c.CredentialId).ToListAsync();
            if (existing.Count >= WebAuthn.MaxDevicesPerProfile)
                return Error(400, "too-many", $"A profile can have at most {WebAuthn.MaxDevicesPerProfile} devices. Remove one first.");

            var options = WebAuthn.For(origin).RequestNewCredential(new RequestNewCredentialParams
            {
                User = new Fido2User { Id = WebAuthn.UserHandle(accountId, id), Name = profile.Name, DisplayName = profile.Name },
                // The same device can't be added twice.
                ExcludeCredentials = existing.Select(c => new PublicKeyCredentialDescriptor(c)).ToList(),
                AuthenticatorSelection = new AuthenticatorSelection
                {
                    // This device's own sensor, not a USB key or another phone.
                    AuthenticatorAttachment = AuthenticatorAttachment.Platform,
                    ResidentKey = ResidentKeyRequirement.Discouraged,
                    UserVerification = UserVerificationRequirement.Required,
                },
                AttestationPreference = AttestationConveyancePreference.None,
            });
            var json = options.ToJson();
            return Results.Ok(new BiometricChallenge(Json(json), webAuthn.Seal("register", accountId, id, origin, json)));
        }).WithSummary("Start turning on fingerprint / face unlock for your profile on this device");

        api.MapPost("/{id}/biometrics", async (string id, BiometricRegistration body, AppDbContext db, CurrentAccount current, WebAuthn webAuthn, CancellationToken ct) =>
        {
            var accountId = current.RequireAccount();
            if (current.ProfileId != id) return NotYours();
            if (webAuthn.Open(body.State, "register", accountId, id) is not var (origin, optionsJson)) return Expired();

            RegisteredPublicKeyCredential credential;
            try
            {
                credential = await WebAuthn.For(origin).MakeNewCredentialAsync(new MakeNewCredentialParams
                {
                    AttestationResponse = body.Response,
                    OriginalOptions = CredentialCreateOptions.FromJson(optionsJson),
                    IsCredentialIdUniqueToUserCallback = async (args, token) =>
                        !await db.ProfileCredentials.IgnoreQueryFilters().AnyAsync(c => c.CredentialId == args.CredentialId, token),
                }, ct);
            }
            catch (Fido2VerificationException)
            {
                return Error(400, "biometric-failed", "This device couldn't be set up. Try again.");
            }

            var name = (body.DeviceName ?? "").Trim();
            var row = new ProfileCredential
            {
                ProfileId = id,
                CredentialId = credential.Id,
                PublicKey = credential.PublicKey,
                SignCount = credential.SignCount,
                DeviceName = name.Length is 0 ? "This device" : name[..Math.Min(name.Length, 80)],
            };
            db.ProfileCredentials.Add(row);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new BiometricRegistered(row.Id, System.Buffers.Text.Base64Url.EncodeToString(row.CredentialId)));
        }).WithSummary("Finish turning on fingerprint / face unlock (checks the device's answer)").RequireRateLimiting(RateLimits.Sensitive);

        api.MapDelete("/{id}/biometrics/{deviceId:guid}", async (string id, Guid deviceId, AppDbContext db, CurrentAccount current) =>
        {
            if (current.ProfileId != id) return NotYours();
            var row = await db.ProfileCredentials.SingleOrDefaultAsync(c => c.ProfileId == id && c.Id == deviceId);
            if (row is null) return Results.NoContent();
            db.ProfileCredentials.Remove(row);
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithSummary("Stop a device opening your profile with a fingerprint or face");

        // ---------------------------------------------------------------- Unlocking (from the profile screen, like the PIN)

        api.MapPost("/{id}/biometric-unlock/options", async (string id, HttpContext http, AppDbContext db, CurrentAccount current, WebAuthn webAuthn) =>
        {
            var accountId = current.RequireAccount();
            if (webAuthn.OriginOf(http) is not { } origin) return BadOrigin();
            var ids = await db.ProfileCredentials.AsNoTracking().Where(c => c.ProfileId == id).Select(c => c.CredentialId).ToListAsync();
            if (ids.Count == 0) return Error(404, "biometric-removed", "Fingerprint unlock is off for this profile. Use your PIN.");

            var options = WebAuthn.For(origin).GetAssertionOptions(new GetAssertionOptionsParams
            {
                AllowedCredentials = ids.Select(c => new PublicKeyCredentialDescriptor(c)).ToList(),
                UserVerification = UserVerificationRequirement.Required,
            });
            var json = options.ToJson();
            return Results.Ok(new BiometricChallenge(Json(json), webAuthn.Seal("unlock", accountId, id, origin, json)));
        }).WithSummary("Start opening a profile with a fingerprint or face").RequireRateLimiting(RateLimits.Pin);

        api.MapPost("/{id}/biometric-unlock", async (string id, BiometricAssertion body, AppDbContext db, CurrentAccount current, WebAuthn webAuthn, ProfileTokens tokens, CancellationToken ct) =>
        {
            var accountId = current.RequireAccount();
            if (webAuthn.Open(body.State, "unlock", accountId, id) is not var (origin, optionsJson)) return Expired();
            var profile = await db.Profiles.SingleOrDefaultAsync(p => p.Id == id, ct);
            if (profile is null) return Error(404, "not-found", "That profile no longer exists.");

            var rawId = body.Response.RawId;
            var row = rawId is null ? null : await db.ProfileCredentials.SingleOrDefaultAsync(c => c.ProfileId == id && c.CredentialId == rawId, ct);
            if (row is null) return Error(404, "biometric-removed", "This device can no longer open the profile with a fingerprint. Use your PIN.");

            VerifyAssertionResult result;
            try
            {
                result = await WebAuthn.For(origin).MakeAssertionAsync(new MakeAssertionParams
                {
                    AssertionResponse = body.Response,
                    OriginalOptions = AssertionOptions.FromJson(optionsJson),
                    StoredPublicKey = row.PublicKey,
                    StoredSignatureCounter = row.SignCount,
                    IsUserHandleOwnerOfCredentialIdCallback = (args, _) =>
                        Task.FromResult(args.UserHandle is null || args.UserHandle.AsSpan().SequenceEqual(WebAuthn.UserHandle(accountId, id))),
                }, ct);
            }
            catch (Fido2VerificationException)
            {
                return Error(400, "biometric-failed", "Couldn't confirm it's you. Try again or use your PIN.");
            }

            row.SignCount = result.SignCount;
            row.LastUsedAt = DateTimeOffset.UtcNow;
            // The person proved it's them on their own device: as good as the right PIN.
            profile.FailedPinAttempts = 0;
            profile.PinLockedUntil = null;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new ProfileSession(tokens.Issue(accountId, profile.Id), ProfileEndpoints.Card(profile)));
        }).WithSummary("Open a profile with a fingerprint or face").RequireRateLimiting(RateLimits.Pin);
    }
}
