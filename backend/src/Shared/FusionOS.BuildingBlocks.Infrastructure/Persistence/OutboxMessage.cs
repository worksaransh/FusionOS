namespace FusionOS.BuildingBlocks.Infrastructure.Persistence;

/// <summary>
/// Transactional outbox row — 03_SYSTEM_ARCHITECTURE.md §4.2. Written in the same
/// DB transaction as the business change; relayed to Kafka by the OutboxDispatcher
/// background service in FusionOS.BuildingBlocks.EventBus. CompanyId is carried
/// alongside the raw event JSON so the generic dispatcher can publish to Kafka
/// (topic key + CloudEvents envelope) without needing to deserialize back into a
/// concrete, module-specific event type.
/// </summary>
public sealed class OutboxMessage
{
    public Guid Id { get; private set; }
    public string EventType { get; private set; } = default!;
    public Guid CompanyId { get; private set; }
    public string Content { get; private set; } = default!;
    public DateTimeOffset OccurredOn { get; private set; }
    public DateTimeOffset? ProcessedOn { get; private set; }
    public string? Error { get; private set; }

    private OutboxMessage() { }

    public static OutboxMessage Create(string eventType, Guid companyId, string jsonContent) => new()
    {
        Id = Guid.NewGuid(),
        EventType = eventType,
        CompanyId = companyId,
        Content = jsonContent,
        OccurredOn = DateTimeOffset.UtcNow,
    };

    public void MarkProcessed() => ProcessedOn = DateTimeOffset.UtcNow;
    public void MarkFailed(string error) => Error = error;

    /// <summary>
    /// A consumer failed (in-process delivery). Counts the attempt in <see cref="Error"/>
    /// ("[attempt n] …") and parks the message as "[dead-letter …]" after
    /// <see cref="OutboxMessageRetry.MaxAttempts"/> so it stops blocking newer events.
    /// Broker outages use <see cref="MarkFailed"/> instead and are retried forever.
    /// </summary>
    public void MarkHandlingFailed(string error)
    {
        var attempts = OutboxMessageRetry.Attempts(Error) + 1;
        var text = attempts >= OutboxMessageRetry.MaxAttempts
            ? $"{OutboxMessageRetry.DeadLetterPrefix} after {attempts} attempts] {error}"
            : $"[attempt {attempts}] {error}";
        Error = text.Length > 2000 ? text[..2000] : text;
    }

    public bool IsDeadLettered => OutboxMessageRetry.IsDeadLetter(Error);

    /// <summary>Puts a parked message back in the queue (e.g. after fixing the data a consumer needed).</summary>
    public void Requeue() => Error = null;
}

public static class OutboxMessageRetry
{
    public const int MaxAttempts = 5;
    public const string DeadLetterPrefix = "[dead-letter";

    public static bool IsDeadLetter(string? error) => error is not null && error.StartsWith(DeadLetterPrefix, StringComparison.Ordinal);

    public static int Attempts(string? error)
    {
        if (error is null || !error.StartsWith("[attempt ", StringComparison.Ordinal)) return 0;
        var end = error.IndexOf(']');
        return end > 9 && int.TryParse(error[9..end], out var n) ? n : 0;
    }
}
