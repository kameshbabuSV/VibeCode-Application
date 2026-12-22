using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;

namespace LifeMaintenance.Api.Auth;

/// <summary>Hashes 4-digit profile PINs (PBKDF2, salted) so a database leak doesn't reveal them.</summary>
public static class PinHasher
{
    const int Iterations = 100_000;

    public static bool IsValidPin(string? pin) => pin is { Length: 4 } && pin.All(char.IsAsciiDigit);

    public static string Hash(string pin)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(pin, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return $"v1.{Iterations}.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string pin, string stored)
    {
        var parts = stored.Split('.');
        if (parts.Length != 4 || parts[0] != "v1" || !int.TryParse(parts[1], out var iterations)) return false;
        var salt = Convert.FromBase64String(parts[2]);
        var expected = Convert.FromBase64String(parts[3]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(pin, salt, iterations, HashAlgorithmName.SHA256, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }
}

/// <summary>
/// A profile token says "this device opened profile X of login Y with its PIN". The web app sends it
/// in the X-Profile-Token header next to the Supabase access token. It is signed and encrypted by
/// ASP.NET Data Protection and expires on its own; the app also forgets it when it locks.
/// </summary>
public class ProfileTokens(IDataProtectionProvider provider)
{
    public const string Header = "X-Profile-Token";
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);

    readonly ITimeLimitedDataProtector _protector = provider.CreateProtector("LifeMaintenance.ProfileToken.v1").ToTimeLimitedDataProtector();

    public string Issue(Guid accountId, string profileId) => _protector.Protect($"{accountId:N}|{profileId}", Lifetime);

    /// <summary>The profile id, if the token is genuine, unexpired and for this login.</summary>
    public string? Read(string? token, Guid accountId)
    {
        if (string.IsNullOrEmpty(token)) return null;
        try
        {
            var parts = _protector.Unprotect(token).Split('|', 2);
            return parts.Length == 2 && parts[0] == accountId.ToString("N") ? parts[1] : null;
        }
        catch (CryptographicException)
        {
            return null; // tampered, expired, or signed with a key this server no longer has
        }
    }
}

/// <summary>Reads Supabase's "amr" claim: how and when the user last proved who they are.</summary>
public static class SignInProof
{
    /// <summary>How recent a password sign-in must be to reset a forgotten PIN.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    /// <summary>True if the token comes from entering the account password (or an email code) within the window.</summary>
    public static bool IsFresh(System.Security.Claims.ClaimsPrincipal user, DateTimeOffset now)
    {
        foreach (var claim in user.FindAll("amr"))
        {
            foreach (var (method, at) in Read(claim.Value))
                if (method is "password" or "otp" && now - at < Window && at - now < TimeSpan.FromMinutes(1)) return true;
        }
        return false;
    }

    // The claim is a JSON list of {"method": "password", "timestamp": 1700000000}; token handlers may
    // hand it over whole or one entry per claim.
    static IEnumerable<(string Method, DateTimeOffset At)> Read(string value)
    {
        JsonElement root;
        try { root = JsonDocument.Parse(value).RootElement; }
        catch (JsonException) { yield break; }
        var entries = root.ValueKind == JsonValueKind.Array ? root.EnumerateArray().ToList() : [root];
        foreach (var e in entries)
        {
            if (e.ValueKind != JsonValueKind.Object) continue;
            if (!e.TryGetProperty("method", out var m) || m.ValueKind != JsonValueKind.String) continue;
            if (!e.TryGetProperty("timestamp", out var t) || !t.TryGetInt64(out var seconds)) continue;
            yield return (m.GetString()!, DateTimeOffset.FromUnixTimeSeconds(seconds));
        }
    }
}
