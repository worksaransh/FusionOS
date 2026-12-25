using System.Text.Json;
using FusionOS.BuildingBlocks.Infrastructure.Persistence;
using FusionOS.SharedKernel.Events;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace FusionOS.BuildingBlocks.EventBus;

/// <summary>Which transport carries integration events between modules (config "EventBus:Transport").</summary>
public sealed class EventBusOptions
{
    public const string SectionName = "EventBus";

    /// <summary>
    /// "InProcess" (default): the outbox dispatcher hands each event straight to the
    /// consumers registered in this process — no broker needed, which is what a single
    /// modular-monolith install (local, Wi‑Fi, on-prem) runs on.
    /// "Kafka": publish to Kafka and consume with <see cref="KafkaConsumerHostedService"/>
    /// (multi-instance / scale-out deployments; docker-compose.yml sets this).
    /// </summary>
    public string Transport { get; set; } = "InProcess";

    public bool UseKafka => string.Equals(Transport?.Trim(), "Kafka", StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// Thrown when an in-process consumer fails. The outbox dispatcher counts these
/// attempts and parks the message after <see cref="Persistence.OutboxMessageRetry.MaxAttempts"/>
/// so one bad event cannot block the rest (Kafka connection failures are not counted).
/// </summary>
public sealed class IntegrationEventHandlingException(string eventType, string consumer, Exception inner)
    : Exception($"{consumer} failed to handle {eventType}: {inner.Message}", inner)
{
    public string EventType { get; } = eventType;
    public string Consumer { get; } = consumer;
}

/// <summary>
/// Delivers outbox events to every <see cref="IIntegrationEventConsumer"/> for the event
/// type, in-process, each consumer in its own DI scope (own DbContext / unit of work, the
/// same isolation the Kafka consumer host gives). Delivery stays at-least-once: the outbox
/// row is marked processed only after all consumers succeed, and consumers dedupe through
/// their module's ProcessedIntegrationEvent ledger, so retrying after a partial failure
/// does not apply an event twice.
/// </summary>
public sealed class InProcessEventBus(IServiceScopeFactory scopeFactory, ILogger<InProcessEventBus> logger) : IEventBus
{
    public Task PublishAsync(IntegrationEvent integrationEvent, CancellationToken cancellationToken = default) =>
        PublishRawAsync(integrationEvent.EventType, integrationEvent.CompanyId, integrationEvent.Id, integrationEvent.OccurredOn,
            JsonSerializer.Serialize(integrationEvent, integrationEvent.GetType()), cancellationToken);

    public async Task PublishRawAsync(string eventType, Guid companyId, Guid eventId, DateTimeOffset occurredOn, string payloadJson, CancellationToken cancellationToken = default)
    {
        List<Type> consumerTypes;
        using (var discovery = scopeFactory.CreateScope())
        {
            consumerTypes = discovery.ServiceProvider.GetServices<IIntegrationEventConsumer>()
                .Where(c => c.EventType == eventType)
                .Select(c => c.GetType())
                .ToList();
        }

        foreach (var consumerType in consumerTypes)
        {
            using var scope = scopeFactory.CreateScope();
            // Route the consumer's idempotency ledger to its own module's schema.
            var eventScope = scope.ServiceProvider.GetService<IntegrationEventScope>();
            if (eventScope is not null) eventScope.Module = IntegrationEventScope.ModuleOf(consumerType);
            var consumer = scope.ServiceProvider.GetServices<IIntegrationEventConsumer>().First(c => c.GetType() == consumerType);
            try
            {
                await consumer.HandleAsync(eventId, companyId, payloadJson, cancellationToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "{Consumer} failed to handle {EventType} event {EventId}", consumerType.Name, eventType, eventId);
                throw new IntegrationEventHandlingException(eventType, consumerType.Name, ex);
            }
        }

        if (consumerTypes.Count > 0)
            logger.LogDebug("Delivered {EventType} event {EventId} to {Count} consumer(s) in-process", eventType, eventId, consumerTypes.Count);
    }
}
