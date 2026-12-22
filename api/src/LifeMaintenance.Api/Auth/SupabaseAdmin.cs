using System.Net.Http.Headers;

namespace LifeMaintenance.Api.Auth;

/// <summary>Supabase Auth admin calls. Uses the secret key, so it only ever runs on the server.</summary>
public class SupabaseAdmin(HttpClient http, SupabaseOptions options)
{
    /// <summary>False when the API isn't connected to Supabase at all (local mock work and tests).</summary>
    public bool Connected => !string.IsNullOrEmpty(options.Url);
    public bool Configured => Connected && !string.IsNullOrEmpty(options.SecretKey);

    /// <summary>Deletes the sign-in. Its refresh tokens stop working at once; an access token already issued lasts until it expires (at most an hour).</summary>
    public async Task DeleteUserAsync(Guid authUserId, CancellationToken ct)
    {
        var req = new HttpRequestMessage(HttpMethod.Delete, $"{options.Url.TrimEnd('/')}/auth/v1/admin/users/{authUserId}");
        req.Headers.Add("apikey", options.SecretKey);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.SecretKey);
        using var res = await http.SendAsync(req, ct);
        // Already gone counts as done.
        if (!res.IsSuccessStatusCode && res.StatusCode != System.Net.HttpStatusCode.NotFound)
            throw new InvalidOperationException($"Deleting the sign-in failed ({(int)res.StatusCode}): {await res.Content.ReadAsStringAsync(ct)}");
    }
}
