using FusionOS.SharedKernel.Events;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FusionOS.BuildingBlocks.Infrastructure.Persistence;

/// <summary>
/// Which module's integration-event consumer is running in the current DI scope. Set by
/// the event dispatchers (in-process bus, Kafka consumer host) before they resolve the
/// consumer, so <see cref="IProcessedIntegrationEventStore"/> resolves to that module's
/// own DbContext.
/// </summary>
public sealed class IntegrationEventScope
{
    public string? Module { get; set; }

    /// <summary>"FusionOS.Modules.Finance.Application…" → "Finance".</summary>
    public static string? ModuleOf(Type type)
    {
        var ns = type.Namespace ?? "";
        const string prefix = "FusionOS.Modules.";
        if (!ns.StartsWith(prefix, StringComparison.Ordinal)) return null;
        var rest = ns[prefix.Length..];
        var dot = rest.IndexOf('.');
        return dot < 0 ? rest : rest[..dot];
    }
}

/// <summary>
/// Registers a module's idempotency ledger (ProcessedIntegrationEvents in that module's
/// schema). Every module used to register its store as THE IProcessedIntegrationEventStore,
/// so in the single host the last module registered won: consumers in other modules marked
/// events processed on a foreign DbContext that their unit of work never saved, and their
/// "already processed?" check read the wrong schema — the dedupe guard silently did nothing.
/// Now each module's store is keyed by module name and the unkeyed store routes to the
/// module of the consumer being dispatched (<see cref="IntegrationEventScope"/>).
/// </summary>
public static class ModuleProcessedEventStores
{
    public static IServiceCollection AddProcessedIntegrationEventStore<TContext>(this IServiceCollection services)
        where TContext : BaseDbContext
    {
        var module = IntegrationEventScope.ModuleOf(typeof(TContext))
            ?? throw new InvalidOperationException($"{typeof(TContext).FullName} is not in a FusionOS.Modules.* namespace.");
        services.AddKeyedScoped<IProcessedIntegrationEventStore>(module, (sp, _) => new EfProcessedIntegrationEventStore<TContext>(sp.GetRequiredService<TContext>()));
        return services.AddRoutedProcessedIntegrationEventStore();
    }

    /// <summary>The unkeyed store consumers inject: routes to the dispatching module's keyed store.</summary>
    public static IServiceCollection AddRoutedProcessedIntegrationEventStore(this IServiceCollection services)
    {
        services.TryAddScoped<IntegrationEventScope>();
        services.TryAddScoped<IProcessedIntegrationEventStore, RoutedProcessedIntegrationEventStore>();
        return services;
    }

    /// <summary>
    /// Resolves the target module lazily (at call time), so consumers can be constructed
    /// for discovery before the dispatcher has chosen which one to run.
    /// </summary>
    private sealed class RoutedProcessedIntegrationEventStore(IServiceProvider services, IntegrationEventScope scope) : IProcessedIntegrationEventStore
    {
        private IProcessedIntegrationEventStore Target =>
            services.GetKeyedService<IProcessedIntegrationEventStore>(scope.Module
                ?? throw new InvalidOperationException("Integration event consumer ran without IntegrationEventScope.Module set by its dispatcher."))
            ?? throw new InvalidOperationException($"Module '{scope.Module}' has no processed-integration-event store registered.");

        public Task<bool> HasProcessedAsync(Guid eventId, CancellationToken cancellationToken = default) => Target.HasProcessedAsync(eventId, cancellationToken);

        public void MarkProcessed(Guid eventId, string eventType) => Target.MarkProcessed(eventId, eventType);
    }
}
