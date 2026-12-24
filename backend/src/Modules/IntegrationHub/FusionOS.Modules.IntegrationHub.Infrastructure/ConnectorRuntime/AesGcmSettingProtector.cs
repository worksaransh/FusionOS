using System.Security.Cryptography;
using System.Text;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;

/// <summary>
/// AES-256-GCM encryption of connector settings. The key comes from
/// configuration <c>IntegrationHub:VaultKey</c> (env var
/// <c>IntegrationHub__VaultKey</c>, base64 of 32 bytes — e.g. from a KMS or
/// secrets manager). Production refuses to start encrypting without it.
/// In Development only, a random key is generated once and kept in the
/// user's local app-data folder (never in the repository) so a developer can
/// use the library without setup.
///
/// Each value is bound to its company, connection and setting name via GCM
/// associated data, so a ciphertext copied to another row will not decrypt.
/// Format: base64(nonce[12] | tag[16] | ciphertext).
/// </summary>
public sealed class AesGcmSettingProtector : ISettingProtector
{
    private readonly Lazy<byte[]> _key;

    public AesGcmSettingProtector(IConfiguration configuration, IHostEnvironment environment, ILogger<AesGcmSettingProtector> logger)
    {
        _key = new Lazy<byte[]>(() => LoadKey(configuration, environment, logger));
    }

    public int CurrentKeyVersion => 1;

    public string Protect(string plainText, Guid companyId, Guid connectionId, string name)
    {
        var nonce = RandomNumberGenerator.GetBytes(12);
        var plain = Encoding.UTF8.GetBytes(plainText);
        var cipher = new byte[plain.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(_key.Value, 16);
        aes.Encrypt(nonce, plain, cipher, tag, Aad(companyId, connectionId, name));
        return Convert.ToBase64String([.. nonce, .. tag, .. cipher]);
    }

    public string Unprotect(string cipherText, int keyVersion, Guid companyId, Guid connectionId, string name)
    {
        var bytes = Convert.FromBase64String(cipherText);
        if (bytes.Length < 28) throw new CryptographicException("Stored setting is corrupt.");
        var nonce = bytes.AsSpan(0, 12);
        var tag = bytes.AsSpan(12, 16);
        var cipher = bytes.AsSpan(28);
        var plain = new byte[cipher.Length];
        using var aes = new AesGcm(_key.Value, 16);
        aes.Decrypt(nonce, cipher, tag, plain, Aad(companyId, connectionId, name));
        return Encoding.UTF8.GetString(plain);
    }

    private static byte[] Aad(Guid companyId, Guid connectionId, string name) =>
        Encoding.UTF8.GetBytes($"{companyId:N}|{connectionId:N}|{name}");

    private static byte[] LoadKey(IConfiguration configuration, IHostEnvironment environment, ILogger logger)
    {
        var configured = configuration["IntegrationHub:VaultKey"];
        if (!string.IsNullOrWhiteSpace(configured))
        {
            var key = Convert.FromBase64String(configured.Trim());
            if (key.Length != 32) throw new InvalidOperationException("IntegrationHub:VaultKey must be base64 of exactly 32 bytes.");
            return key;
        }

        if (!environment.IsDevelopment())
            throw new InvalidOperationException("IntegrationHub:VaultKey is not configured. Set the IntegrationHub__VaultKey environment variable (base64, 32 bytes) before storing connector credentials.");

        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FusionOS");
        var file = Path.Combine(dir, "dev-vault.key");
        if (File.Exists(file)) return Convert.FromBase64String(File.ReadAllText(file).Trim());

        Directory.CreateDirectory(dir);
        var fresh = RandomNumberGenerator.GetBytes(32);
        File.WriteAllText(file, Convert.ToBase64String(fresh));
        logger.LogWarning("Generated a development vault key at {Path}. Configure IntegrationHub:VaultKey for any shared or production environment.", file);
        return fresh;
    }
}
