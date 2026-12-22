using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using LifeMaintenance.Api.Auth;

namespace LifeMaintenance.Api.Storage;

/// <summary>
/// Payment receipts in a private Supabase Storage bucket. Only this API holds the secret key;
/// the browser uploads through the API and views files through short-lived signed links.
/// Files are stored under "{accountId}/…" so one login can never read another's receipts.
/// </summary>
public class ReceiptStorage(HttpClient http, SupabaseOptions options, ILogger<ReceiptStorage> log)
{
    public const string Bucket = "receipts";
    public const long MaxBytes = 5 * 1024 * 1024;

    public static readonly Dictionary<string, string> AllowedTypes = new()
    {
        ["image/jpeg"] = ".jpg",
        ["image/png"] = ".png",
        ["image/webp"] = ".webp",
        ["application/pdf"] = ".pdf",
    };

    public bool Configured => !string.IsNullOrEmpty(options.Url) && !string.IsNullOrEmpty(options.SecretKey);

    string Base => options.Url.TrimEnd('/') + "/storage/v1";

    HttpRequestMessage Request(HttpMethod method, string path, HttpContent? content = null)
    {
        var req = new HttpRequestMessage(method, Base + path) { Content = content };
        req.Headers.Add("apikey", options.SecretKey);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.SecretKey);
        return req;
    }

    /// <summary>Creates the private bucket on first use. Safe to call repeatedly.</summary>
    public async Task EnsureBucketAsync(CancellationToken ct = default)
    {
        if (!Configured) return;
        var body = JsonContent.Create(new
        {
            id = Bucket,
            name = Bucket,
            @public = false,
            file_size_limit = MaxBytes,
            allowed_mime_types = AllowedTypes.Keys.ToArray(),
        });
        using var res = await http.SendAsync(Request(HttpMethod.Post, "/bucket", body), ct);
        if (!res.IsSuccessStatusCode)
        {
            var text = await res.Content.ReadAsStringAsync(ct);
            // "already exists" is the normal case after the first start.
            if (!text.Contains("already exists", StringComparison.OrdinalIgnoreCase) && !text.Contains("Duplicate", StringComparison.OrdinalIgnoreCase))
                log.LogWarning("Could not create receipts bucket: {Status} {Body}", (int)res.StatusCode, text);
        }
    }

    public async Task<string> UploadAsync(Guid accountId, Stream content, string contentType, CancellationToken ct)
    {
        var path = $"{accountId}/{DateTime.UtcNow:yyyy-MM}/{Guid.NewGuid():N}{AllowedTypes[contentType]}";
        var file = new StreamContent(content);
        file.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        using var res = await http.SendAsync(Request(HttpMethod.Post, $"/object/{Bucket}/{path}", file), ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException($"Upload failed ({(int)res.StatusCode}): {await res.Content.ReadAsStringAsync(ct)}");
        return path;
    }

    /// <summary>A link that works for a few minutes, so receipts are never publicly reachable.</summary>
    public async Task<string?> SignedUrlAsync(string path, int seconds, CancellationToken ct)
    {
        using var res = await http.SendAsync(Request(HttpMethod.Post, $"/object/sign/{Bucket}/{path}", JsonContent.Create(new { expiresIn = seconds })), ct);
        if (!res.IsSuccessStatusCode) return null;
        var signed = await res.Content.ReadFromJsonAsync<SignResponse>(ct);
        return signed?.SignedUrl is { } url ? Base + url : null;
    }

    public async Task DeleteAsync(string path, CancellationToken ct)
    {
        using var res = await http.SendAsync(Request(HttpMethod.Delete, $"/object/{Bucket}/{path}"), ct);
        if (!res.IsSuccessStatusCode && res.StatusCode != System.Net.HttpStatusCode.NotFound)
            throw new InvalidOperationException($"Delete failed ({(int)res.StatusCode}).");
    }

    /// <summary>Deletes every file the login uploaded (everything under "{accountId}/"). Returns how many were removed.</summary>
    public async Task<int> DeleteAllAsync(Guid accountId, CancellationToken ct)
    {
        if (!Configured) return 0;
        var files = new List<string>();
        var folders = new Queue<string>([accountId.ToString()]);
        while (folders.Count > 0)
        {
            var folder = folders.Dequeue();
            for (var offset = 0; ; offset += ListPage)
            {
                var body = JsonContent.Create(new { prefix = folder, limit = ListPage, offset });
                using var res = await http.SendAsync(Request(HttpMethod.Post, $"/object/list/{Bucket}", body), ct);
                if (!res.IsSuccessStatusCode)
                    throw new InvalidOperationException($"Listing files failed ({(int)res.StatusCode}).");
                var page = await res.Content.ReadFromJsonAsync<List<ListedObject>>(ct) ?? [];
                foreach (var item in page)
                {
                    // Folders come back without an id.
                    if (item.Id is null) folders.Enqueue($"{folder}/{item.Name}");
                    else files.Add($"{folder}/{item.Name}");
                }
                if (page.Count < ListPage) break;
            }
        }
        foreach (var batch in files.Chunk(ListPage))
        {
            using var res = await http.SendAsync(Request(HttpMethod.Delete, $"/object/{Bucket}", JsonContent.Create(new { prefixes = batch })), ct);
            if (!res.IsSuccessStatusCode)
                throw new InvalidOperationException($"Deleting files failed ({(int)res.StatusCode}).");
        }
        return files.Count;
    }

    const int ListPage = 1000;

    record ListedObject([property: JsonPropertyName("name")] string Name, [property: JsonPropertyName("id")] string? Id);

    record SignResponse([property: JsonPropertyName("signedURL")] string? SignedUrl);

    /// <summary>Checks the file really is what its type claims (first bytes), not just its name.</summary>
    public static bool LooksLike(string contentType, ReadOnlySpan<byte> head) => contentType switch
    {
        "image/jpeg" => head.Length >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF,
        "image/png" => head.Length >= 8 && head[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }),
        "image/webp" => head.Length >= 12 && head[..4].SequenceEqual("RIFF"u8) && head[8..12].SequenceEqual("WEBP"u8),
        "application/pdf" => head.Length >= 5 && head[..5].SequenceEqual("%PDF-"u8),
        _ => false,
    };
}
