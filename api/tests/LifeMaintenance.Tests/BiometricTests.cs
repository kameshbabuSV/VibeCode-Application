using System.Buffers.Binary;
using System.Buffers.Text;
using System.Formats.Cbor;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace LifeMaintenance.Tests;

/// <summary>Fingerprint / face unlock for profiles, against a software stand-in for a phone's sensor.</summary>
public class BiometricTests : IClassFixture<ApiFactory>
{
    const string Origin = "http://localhost:5173"; // allowed in appsettings.json (Cors:Origins)
    readonly ApiFactory _api;
    public BiometricTests(ApiFactory api) => _api = api;

    /// <summary>What a phone's platform authenticator does: keeps a key pair, signs challenges, counts signatures.</summary>
    sealed class FakeSensor
    {
        public readonly ECDsa Key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        public readonly byte[] CredentialId = RandomNumberGenerator.GetBytes(32);
        public uint Count;

        static string B64(byte[] b) => Base64Url.EncodeToString(b);

        static byte[] ClientData(string type, string challenge, string origin) =>
            Encoding.UTF8.GetBytes($$"""{"type":"{{type}}","challenge":"{{challenge}}","origin":"{{origin}}","crossOrigin":false}""");

        byte[] AuthData(string rpId, byte flags, byte[]? attested = null)
        {
            var data = new List<byte>(SHA256.HashData(Encoding.UTF8.GetBytes(rpId))) { flags };
            var count = new byte[4];
            BinaryPrimitives.WriteUInt32BigEndian(count, Count);
            data.AddRange(count);
            if (attested is not null) data.AddRange(attested);
            return [.. data];
        }

        byte[] CoseKey()
        {
            var p = Key.ExportParameters(false);
            var w = new CborWriter(CborConformanceMode.Ctap2Canonical);
            w.WriteStartMap(5);
            w.WriteInt32(1); w.WriteInt32(2);   // kty: EC2
            w.WriteInt32(3); w.WriteInt32(-7);  // alg: ES256
            w.WriteInt32(-1); w.WriteInt32(1);  // crv: P-256
            w.WriteInt32(-2); w.WriteByteString(p.Q.X!);
            w.WriteInt32(-3); w.WriteByteString(p.Q.Y!);
            w.WriteEndMap();
            return w.Encode();
        }

        /// <summary>The answer to navigator.credentials.create().</summary>
        public object Create(JsonNode options, string origin = Origin)
        {
            var attested = new List<byte>(new byte[16]); // AAGUID: none
            attested.Add((byte)(CredentialId.Length >> 8));
            attested.Add((byte)CredentialId.Length);
            attested.AddRange(CredentialId);
            attested.AddRange(CoseKey());
            var authData = AuthData(options["rp"]!["id"]!.GetValue<string>(), 0x45, [.. attested]); // user present + verified + attested data

            var w = new CborWriter(CborConformanceMode.Ctap2Canonical);
            w.WriteStartMap(3);
            w.WriteTextString("fmt"); w.WriteTextString("none");
            w.WriteTextString("attStmt"); w.WriteStartMap(0); w.WriteEndMap();
            w.WriteTextString("authData"); w.WriteByteString(authData);
            w.WriteEndMap();

            return new
            {
                id = B64(CredentialId),
                rawId = B64(CredentialId),
                type = "public-key",
                response = new { clientDataJSON = B64(ClientData("webauthn.create", options["challenge"]!.GetValue<string>(), origin)), attestationObject = B64(w.Encode()) },
                clientExtensionResults = new { },
            };
        }

        /// <summary>The answer to navigator.credentials.get().</summary>
        public object Get(JsonNode options, byte[]? userHandle = null, ECDsa? signWith = null, string origin = Origin)
        {
            Count++;
            var authData = AuthData(options["rpId"]!.GetValue<string>(), 0x05); // user present + verified
            var clientData = ClientData("webauthn.get", options["challenge"]!.GetValue<string>(), origin);
            var signature = (signWith ?? Key).SignData([.. authData, .. SHA256.HashData(clientData)], HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence);
            return new
            {
                id = B64(CredentialId),
                rawId = B64(CredentialId),
                type = "public-key",
                response = new { authenticatorData = B64(authData), clientDataJSON = B64(clientData), signature = B64(signature), userHandle = userHandle is null ? null : B64(userHandle) },
                clientExtensionResults = new { },
            };
        }
    }

    static HttpClient FromSite(HttpClient c)
    {
        c.DefaultRequestHeaders.Add("Origin", Origin);
        return c;
    }

    static async Task<JsonNode> Json(HttpResponseMessage res)
    {
        var text = await res.Content.ReadAsStringAsync();
        Assert.True(res.IsSuccessStatusCode, text);
        return JsonNode.Parse(text)!;
    }

    static async Task<string> Code(HttpResponseMessage res) => JsonNode.Parse(await res.Content.ReadAsStringAsync())!["code"]!.GetValue<string>();

    /// <summary>Turns on fingerprint unlock for the open profile; returns the device's row id.</summary>
    static async Task<string> TurnOn(HttpClient profile, string profileId, FakeSensor sensor, string device = "Pixel 8")
    {
        var challenge = await Json(await profile.PostAsync($"/api/profiles/{profileId}/biometrics/options", null));
        var options = challenge["options"]!;
        Assert.Equal("localhost", options["rp"]!["id"]!.GetValue<string>());
        Assert.Equal("platform", options["authenticatorSelection"]!["authenticatorAttachment"]!.GetValue<string>());
        Assert.Equal("required", options["authenticatorSelection"]!["userVerification"]!.GetValue<string>());
        var done = await Json(await profile.PostAsJsonAsync($"/api/profiles/{profileId}/biometrics",
            new { state = challenge["state"]!.GetValue<string>(), response = sensor.Create(options), deviceName = device }));
        return done["id"]!.GetValue<string>();
    }

    /// <summary>Asks to unlock from the profile screen (signed in, no profile open) and answers with the sensor.</summary>
    static async Task<HttpResponseMessage> Unlock(HttpClient signedIn, string profileId, Func<JsonNode, object> answer)
    {
        var challenge = await Json(await signedIn.PostAsync($"/api/profiles/{profileId}/biometric-unlock/options", null));
        return await signedIn.PostAsJsonAsync($"/api/profiles/{profileId}/biometric-unlock",
            new { state = challenge["state"]!.GetValue<string>(), response = answer(challenge["options"]!) });
    }

    [Fact]
    public async Task A_fingerprint_opens_the_profile_like_the_right_PIN()
    {
        var user = Guid.NewGuid();
        var owner = FromSite(await _api.Owner(user));
        var sensor = new FakeSensor();
        await TurnOn(owner, "u_k", sensor);

        var devices = (await Json(await owner.GetAsync("/api/profiles/u_k/biometrics"))).AsArray();
        Assert.Equal("Pixel 8", Assert.Single(devices)!["deviceName"]!.GetValue<string>());
        Assert.Equal(Base64Url.EncodeToString(sensor.CredentialId), devices[0]!["credentialId"]!.GetValue<string>());

        // Later, on the profile screen: signed in to the login, no profile open.
        var screen = FromSite(_api.As(user));
        var session = await Json(await Unlock(screen, "u_k", o => sensor.Get(o)));
        Assert.Equal("u_k", session["profile"]!["id"]!.GetValue<string>());

        var opened = _api.As(user);
        opened.DefaultRequestHeaders.Add("X-Profile-Token", session["token"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.OK, (await opened.GetAsync("/api/data")).StatusCode);
        Assert.NotNull((await Json(await owner.GetAsync("/api/profiles/u_k/biometrics"))).AsArray()[0]!["lastUsedAt"]);
    }

    [Fact]
    public async Task Only_the_profiles_own_person_can_turn_it_on_or_see_its_devices()
    {
        var user = Guid.NewGuid();
        var owner = FromSite(await _api.Owner(user));
        var member = FromSite(await _api.NewProfile(user, "u_l", "Lekhaa", "1111"));

        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostAsync("/api/profiles/u_k/biometrics/options", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync("/api/profiles/u_k/biometrics")).StatusCode);
        // Signed in but no profile open: can't add a device to anyone.
        Assert.Equal(HttpStatusCode.Forbidden, (await FromSite(_api.As(user)).PostAsync("/api/profiles/u_k/biometrics/options", null)).StatusCode);

        // Lekhaa's own fingerprint device can't open Kamesh's profile.
        var hers = new FakeSensor();
        await TurnOn(member, "u_l", hers);
        await TurnOn(owner, "u_k", new FakeSensor());
        var res = await Unlock(FromSite(_api.As(user)), "u_k", o => hers.Get(o));
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal("biometric-removed", await Code(res));
    }

    [Fact]
    public async Task A_wrong_key_a_copied_key_or_a_reused_challenge_is_refused()
    {
        var user = Guid.NewGuid();
        var owner = FromSite(await _api.Owner(user));
        var sensor = new FakeSensor();
        await TurnOn(owner, "u_k", sensor);
        var screen = FromSite(_api.As(user));

        // Signed with a different key (someone who only knows the credential id).
        var res = await Unlock(screen, "u_k", o => sensor.Get(o, signWith: ECDsa.Create(ECCurve.NamedCurves.nistP256)));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal("biometric-failed", await Code(res));

        // Claims to be another person's credential.
        res = await Unlock(screen, "u_k", o => sensor.Get(o, userHandle: RandomNumberGenerator.GetBytes(32)));
        Assert.Equal("biometric-failed", await Code(res));

        // Answered for another site.
        res = await Unlock(screen, "u_k", o => sensor.Get(o, origin: "https://evil.example"));
        Assert.Equal("biometric-failed", await Code(res));

        // A genuine unlock, then the same counter value again: a cloned key.
        Assert.True((await Unlock(screen, "u_k", o => sensor.Get(o))).IsSuccessStatusCode);
        res = await Unlock(screen, "u_k", o => { sensor.Count -= 2; return sensor.Get(o); });
        Assert.Equal("biometric-failed", await Code(res));

        // A challenge sealed for one profile can't open another.
        var challenge = await Json(await screen.PostAsync("/api/profiles/u_k/biometric-unlock/options", null));
        await _api.NewProfile(user, "u_l", "Lekhaa", "1111");
        res = await screen.PostAsJsonAsync("/api/profiles/u_l/biometric-unlock",
            new { state = challenge["state"]!.GetValue<string>(), response = sensor.Get(challenge["options"]!) });
        Assert.Equal("expired", await Code(res));
    }

    [Fact]
    public async Task A_removed_device_stops_working_and_unknown_sites_are_refused()
    {
        var user = Guid.NewGuid();
        var owner = FromSite(await _api.Owner(user));
        var sensor = new FakeSensor();
        var deviceId = await TurnOn(owner, "u_k", sensor);

        // The same device can't be added twice (the browser is told to refuse; the server refuses too).
        var again = await Json(await owner.PostAsync("/api/profiles/u_k/biometrics/options", null));
        Assert.Equal(Base64Url.EncodeToString(sensor.CredentialId), again["options"]!["excludeCredentials"]![0]!["id"]!.GetValue<string>());

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/profiles/u_k/biometrics/{deviceId}")).StatusCode);
        var res = await FromSite(_api.As(user)).PostAsync("/api/profiles/u_k/biometric-unlock/options", null);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal("biometric-removed", await Code(res));

        var elsewhere = _api.As(user);
        elsewhere.DefaultRequestHeaders.Add("Origin", "https://evil.example");
        res = await elsewhere.PostAsync("/api/profiles/u_k/biometric-unlock/options", null);
        Assert.Equal("bad-origin", await Code(res));
    }

    [Fact]
    public async Task A_fingerprint_opens_a_profile_locked_by_wrong_PINs()
    {
        var user = Guid.NewGuid();
        var owner = FromSite(await _api.Owner(user));
        var sensor = new FakeSensor();
        await TurnOn(owner, "u_k", sensor);

        var screen = FromSite(_api.As(user));
        for (var i = 0; i < 5; i++) await screen.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin = "0000" });
        Assert.Equal((HttpStatusCode)423, (await screen.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin = "1234" })).StatusCode);

        Assert.True((await Unlock(screen, "u_k", o => sensor.Get(o))).IsSuccessStatusCode);
        Assert.True((await screen.PostAsJsonAsync("/api/profiles/u_k/unlock", new { pin = "1234" })).IsSuccessStatusCode);
    }
}
