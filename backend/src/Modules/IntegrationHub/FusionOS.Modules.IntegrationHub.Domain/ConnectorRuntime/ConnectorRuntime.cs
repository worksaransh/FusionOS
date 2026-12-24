using FusionOS.SharedKernel;

namespace FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;

/// <summary>
/// One configuration value of a connection — API key, OAuth token, shop
/// domain, GSTIN, webhook secret … Every value is stored ENCRYPTED
/// (AES-256-GCM, see the Infrastructure protector); <see cref="IsSecret"/>
/// only controls whether the API may ever show it back (non-secret settings
/// such as a shop domain are shown, secrets never are). Replaces the
/// env-var-only <c>CredentialReference</c> for SaaS tenants, which stays as a
/// fallback for on-prem installs.
/// </summary>
public sealed class ConnectorSetting : TenantAggregateRoot
{
    public Guid ConnectorConnectionId { get; private set; }
    public string Name { get; private set; } = default!;
    public string CipherText { get; private set; } = default!;
    public int KeyVersion { get; private set; }
    public bool IsSecret { get; private set; }

    private ConnectorSetting() { }

    public static ConnectorSetting Create(Guid companyId, Guid connectionId, string name, string cipherText, int keyVersion, bool isSecret)
    {
        if (connectionId == Guid.Empty) throw new ArgumentException("Connection is required.", nameof(connectionId));
        if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("Name is required.", nameof(name));
        return new ConnectorSetting { CompanyId = companyId, ConnectorConnectionId = connectionId, Name = name.Trim(), CipherText = cipherText, KeyVersion = keyVersion, IsSecret = isSecret };
    }

    public void Replace(string cipherText, int keyVersion)
    {
        CipherText = cipherText;
        KeyVersion = keyVersion;
    }
}

public enum StreamRunStatus
{
    Never,
    Succeeded,
    PartiallyFailed,
    Failed,
}

/// <summary>
/// State of one data stream (e.g. "orders", "settlements") of one connection:
/// whether it is scheduled, how often, the <see cref="Cursor"/> to resume
/// from (an updated-at timestamp, page token or report id — opaque to
/// FusionOS), and the health of the last run. The scheduler runs a stream when
/// <see cref="Enabled"/> and <see cref="NextRunAt"/> is due.
/// </summary>
public sealed class ConnectorStreamState : TenantAggregateRoot
{
    public Guid ConnectorConnectionId { get; private set; }
    public string Stream { get; private set; } = default!;
    public bool Enabled { get; private set; }
    public int IntervalMinutes { get; private set; }
    public string? Cursor { get; private set; }
    public DateTimeOffset? LastRunAt { get; private set; }
    public DateTimeOffset? NextRunAt { get; private set; }
    public StreamRunStatus LastStatus { get; private set; } = StreamRunStatus.Never;
    public int ConsecutiveFailures { get; private set; }
    public string? LastError { get; private set; }
    public int LastRecordCount { get; private set; }

    private ConnectorStreamState() { }

    public static ConnectorStreamState Create(Guid companyId, Guid connectionId, string stream, int intervalMinutes)
    {
        if (string.IsNullOrWhiteSpace(stream)) throw new ArgumentException("Stream is required.", nameof(stream));
        return new ConnectorStreamState
        {
            CompanyId = companyId,
            ConnectorConnectionId = connectionId,
            Stream = stream.Trim(),
            IntervalMinutes = Math.Clamp(intervalMinutes, 1, 1440),
        };
    }

    public void Configure(bool enabled, int intervalMinutes, DateTimeOffset now)
    {
        Enabled = enabled;
        IntervalMinutes = Math.Clamp(intervalMinutes, 1, 1440);
        NextRunAt = enabled ? (NextRunAt is { } n && n > now ? n : now) : null;
    }

    public void ResetCursor() => Cursor = null;

    public void RecordRun(DateTimeOffset now, string? cursor, int records, int failed, string? error)
    {
        LastRunAt = now;
        Cursor = cursor;
        LastRecordCount = records;
        if (error is not null)
        {
            LastStatus = StreamRunStatus.Failed;
            ConsecutiveFailures++;
            LastError = error.Length > 1000 ? error[..1000] : error;
        }
        else
        {
            LastStatus = failed > 0 ? StreamRunStatus.PartiallyFailed : StreamRunStatus.Succeeded;
            ConsecutiveFailures = 0;
            LastError = failed > 0 ? $"{failed} record(s) failed — see the sync log." : null;
        }
        // Back off after repeated failures: interval × 2^(failures-1), capped at 24 h.
        var factor = ConsecutiveFailures == 0 ? 1 : Math.Min(1 << Math.Min(ConsecutiveFailures - 1, 10), 1440 / Math.Max(IntervalMinutes, 1));
        NextRunAt = Enabled ? now.AddMinutes(IntervalMinutes * Math.Max(factor, 1)) : null;
    }
}

public enum SyncItemStatus
{
    Succeeded,
    Duplicate,
    Failed,
    DeadLetter,
}

/// <summary>
/// One record a connection pulled or received (an order, a payout, a webhook
/// event) and what happened to it. Failed records are retried on the next run
/// up to <see cref="MaxAttempts"/>; after that they become
/// <see cref="SyncItemStatus.DeadLetter"/> and wait for a manual retry.
/// <see cref="ContentHash"/> makes ingestion idempotent: the same payload for
/// the same external id is recorded once.
/// </summary>
public sealed class ConnectorSyncItem : TenantAggregateRoot
{
    public const int MaxAttempts = 3;
    public const int MaxPayloadLength = 16_000;

    public Guid ConnectorConnectionId { get; private set; }
    public string Stream { get; private set; } = default!;
    public string ExternalId { get; private set; } = default!;
    public string ContentHash { get; private set; } = default!;
    public SyncItemStatus Status { get; private set; }
    public int Attempts { get; private set; }
    public string? Error { get; private set; }
    public string? Payload { get; private set; }
    public string? Summary { get; private set; }
    public DateTimeOffset LastAttemptAt { get; private set; }

    private ConnectorSyncItem() { }

    public static ConnectorSyncItem Create(Guid companyId, Guid connectionId, string stream, string externalId, string contentHash, string? payload, string? summary, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(externalId)) throw new ArgumentException("External id is required.", nameof(externalId));
        return new ConnectorSyncItem
        {
            CompanyId = companyId,
            ConnectorConnectionId = connectionId,
            Stream = stream,
            ExternalId = externalId.Length > 200 ? externalId[..200] : externalId,
            ContentHash = contentHash,
            Payload = payload is { Length: > MaxPayloadLength } ? payload[..MaxPayloadLength] : payload,
            Summary = summary is { Length: > 300 } ? summary[..300] : summary,
            LastAttemptAt = now,
        };
    }

    public void Succeed(DateTimeOffset now)
    {
        Attempts++;
        Status = SyncItemStatus.Succeeded;
        Error = null;
        LastAttemptAt = now;
    }

    public void Fail(string error, DateTimeOffset now)
    {
        Attempts++;
        Error = error.Length > 1000 ? error[..1000] : error;
        Status = Attempts >= MaxAttempts ? SyncItemStatus.DeadLetter : SyncItemStatus.Failed;
        LastAttemptAt = now;
    }

    public void MarkDuplicate(DateTimeOffset now)
    {
        Status = SyncItemStatus.Duplicate;
        LastAttemptAt = now;
    }

    /// <summary>Manual retry of a dead-lettered record: gives it a fresh set of attempts.</summary>
    public void Requeue()
    {
        if (Status != SyncItemStatus.DeadLetter && Status != SyncItemStatus.Failed)
            throw new InvalidOperationException("Only failed or dead-lettered records can be retried.");
        Status = SyncItemStatus.Failed;
        Attempts = 0;
    }

    /// <summary>
    /// Re-opens any record for another attempt (used by outbound pushes: the same stock
    /// value can become current again after it changed in between).
    /// </summary>
    public void Reopen()
    {
        Status = SyncItemStatus.Failed;
        Attempts = 0;
        Error = null;
    }

    /// <summary>Appends what FusionOS did with the record ("Sales order created", "Skipped: cancelled"); replaces an earlier note.</summary>
    public void Annotate(string note)
    {
        var head = Summary is null ? null : Summary.Split(" → ")[0];
        var text = string.IsNullOrEmpty(head) ? note : $"{head} → {note}";
        Summary = text.Length > 300 ? text[..300] : text;
    }
}
