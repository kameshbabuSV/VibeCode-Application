using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

namespace LifeMaintenance.Api.Auth;

public class SupabaseOptions
{
    /// <summary>Project URL, e.g. https://abcd.supabase.co</summary>
    public string Url { get; set; } = "";
    /// <summary>Only for projects still on the legacy shared JWT secret. New projects sign tokens with keys published at /auth/v1/.well-known/jwks.json, so leave this empty.</summary>
    public string? JwtSecret { get; set; }
    /// <summary>Secret API key (sb_secret_…). Server-side only: used for receipt storage. Keep it in user-secrets.</summary>
    public string? SecretKey { get; set; }
}

/// <summary>
/// Validates the access token Supabase Auth issues to the web app. The API never sees passwords:
/// sign-up, email codes and password resets all happen in Supabase.
/// </summary>
public static class SupabaseAuth
{
    public static IServiceCollection AddSupabaseAuth(this IServiceCollection services, IConfiguration config)
    {
        var options = config.GetSection("Supabase").Get<SupabaseOptions>() ?? new SupabaseOptions();
        var issuer = options.Url.TrimEnd('/') + "/auth/v1";
        var jwks = new JwksCache(issuer + "/.well-known/jwks.json");

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
        {
            o.MapInboundClaims = false; // keep "sub" and "email" as Supabase names them
            o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = issuer,
                ValidAudience = "authenticated",
                ValidateIssuer = !string.IsNullOrEmpty(options.Url),
                ValidateLifetime = true,
                ClockSkew = TimeSpan.FromSeconds(30),
                IssuerSigningKeyResolver = (_, _, kid, _) =>
                {
                    var keys = new List<SecurityKey>();
                    if (!string.IsNullOrEmpty(options.JwtSecret))
                        keys.Add(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.JwtSecret)));
                    if (!string.IsNullOrEmpty(options.Url))
                        keys.AddRange(jwks.GetKeys(kid));
                    return keys;
                },
            };
        });
        services.AddAuthorization();
        return services;
    }
}

/// <summary>Fetches Supabase's public signing keys and caches them for an hour (refetching early when an unknown key id shows up).</summary>
public class JwksCache(string url)
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(10) };
    readonly Lock _lock = new();
    IList<SecurityKey> _keys = [];
    DateTimeOffset _fetchedAt = DateTimeOffset.MinValue;

    public IEnumerable<SecurityKey> GetKeys(string? kid)
    {
        lock (_lock)
        {
            var stale = DateTimeOffset.UtcNow - _fetchedAt > TimeSpan.FromHours(1);
            var unknown = kid is not null && _keys.All(k => k.KeyId != kid) && DateTimeOffset.UtcNow - _fetchedAt > TimeSpan.FromMinutes(1);
            if (stale || unknown)
            {
                try
                {
                    var json = Http.GetStringAsync(url).GetAwaiter().GetResult();
                    _keys = new JsonWebKeySet(json).GetSigningKeys();
                }
                catch (Exception)
                {
                    // Keep the previous keys; the token simply fails validation if none match.
                }
                _fetchedAt = DateTimeOffset.UtcNow;
            }
            return _keys;
        }
    }
}
