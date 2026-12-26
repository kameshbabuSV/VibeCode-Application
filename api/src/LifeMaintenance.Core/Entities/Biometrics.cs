using System.Text.Json.Serialization;

namespace LifeMaintenance.Core.Entities;

/// <summary>
/// A phone or computer that can open one profile with its fingerprint, face or screen lock instead of
/// the PIN (WebAuthn). Only the device's public key is kept: the fingerprint or face never leaves the
/// device. One row per profile per device.
/// </summary>
public class ProfileCredential : IAccountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    [JsonIgnore] public Guid AccountId { get; set; }
    public string ProfileId { get; set; } = "";
    /// <summary>The credential id the device chose. Unique across all logins.</summary>
    public byte[] CredentialId { get; set; } = [];
    /// <summary>The device's public key (COSE). Checks the signature on every unlock.</summary>
    public byte[] PublicKey { get; set; } = [];
    /// <summary>The device's signature counter, when it keeps one; a counter going backwards means a copied key.</summary>
    public uint SignCount { get; set; }
    /// <summary>What the person sees in Settings, e.g. "Android phone" or "iPhone".</summary>
    public string DeviceName { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? LastUsedAt { get; set; }
}
