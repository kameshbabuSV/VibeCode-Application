using LifeMaintenance.Api.Auth;
using LifeMaintenance.Api.Storage;

namespace LifeMaintenance.Api.Endpoints;

public record ReceiptDto(string Path, string FileName, string ContentType, long Size);

public static class ReceiptEndpoints
{
    public static void MapReceiptEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/receipts").RequireAuthorization().WithTags("Receipts");

        // Upload a photo or PDF of a receipt (max 5 MB). The payment keeps the returned path.
        api.MapPost("/", async (IFormFile file, ReceiptStorage storage, CurrentAccount me, CancellationToken ct) =>
        {
            if (!storage.Configured) return Results.Problem("Receipt storage isn't set up on the server (Supabase:SecretKey missing).", statusCode: 503);
            if (file.Length == 0) return Results.BadRequest(new { error = "The file is empty." });
            if (file.Length > ReceiptStorage.MaxBytes) return Results.BadRequest(new { error = "Receipts can be up to 5 MB." });
            var type = file.ContentType.ToLowerInvariant();
            if (!ReceiptStorage.AllowedTypes.ContainsKey(type)) return Results.BadRequest(new { error = "Use a JPG, PNG, WebP or PDF file." });

            await using var stream = file.OpenReadStream();
            var head = new byte[12];
            var read = await stream.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false, ct);
            if (!ReceiptStorage.LooksLike(type, head.AsSpan(0, read))) return Results.BadRequest(new { error = "That file doesn't look like a valid image or PDF." });
            stream.Position = 0;

            var path = await storage.UploadAsync(me.RequireAccount(), stream, type, ct);
            var name = Path.GetFileName(file.FileName);
            return Results.Ok(new ReceiptDto(path, string.IsNullOrWhiteSpace(name) ? "receipt" : name, type, file.Length));
        }).DisableAntiforgery().RequireRateLimiting(RateLimits.Uploads); // bearer-token API, no cookies

        // Short-lived link to view or download a receipt.
        api.MapGet("/link", async (string path, ReceiptStorage storage, CurrentAccount me, CancellationToken ct) =>
        {
            if (!Owns(path, me)) return Results.NotFound();
            var url = await storage.SignedUrlAsync(path, 300, ct);
            return url is null ? Results.NotFound() : Results.Ok(new { url });
        });

        api.MapDelete("/", async (string path, ReceiptStorage storage, CurrentAccount me, CancellationToken ct) =>
        {
            if (!Owns(path, me)) return Results.NotFound();
            await storage.DeleteAsync(path, ct);
            return Results.NoContent();
        });
    }

    /// <summary>Receipts live under "{accountId}/"; anything else (or "..") is someone else's or invalid.</summary>
    static bool Owns(string path, CurrentAccount me) =>
        me.AccountId is { } id && path.StartsWith($"{id}/", StringComparison.Ordinal) && !path.Contains("..") && !path.Contains('\\');
}
