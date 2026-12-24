using FusionOS.BuildingBlocks.Application;
using FusionOS.BuildingBlocks.Application.Modularity;
using FusionOS.BuildingBlocks.EventBus;
using FusionOS.Modules.IntegrationHub.Application.ConnectorConnections.Contracts;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSyncRuns.Contracts;
using FusionOS.Modules.IntegrationHub.Application.IntegrationConnectors.Commands.CreateIntegrationConnector;
using FusionOS.Modules.IntegrationHub.Application.IntegrationConnectors.Contracts;
using FusionOS.Modules.IntegrationHub.Application.Migrations.Contracts;
using FusionOS.Modules.IntegrationHub.Application.Sync;
using FusionOS.Modules.IntegrationHub.Infrastructure.Persistence;
using FusionOS.Modules.IntegrationHub.Infrastructure.Repositories;
using FusionOS.Modules.IntegrationHub.Infrastructure.Sync;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FusionOS.Modules.IntegrationHub.Api;

/// <summary>
/// Phase 9 — Integration Hub, first slice (2026-07-18). Registers the module's DbContext,
/// IntegrationConnectors + ConnectorConnections CQRS, repositories, and the outbox
/// dispatcher that relays IntegrationConnectorCreated/ConnectorConnected to Kafka
/// (03_SYSTEM_ARCHITECTURE.md §4.2). IntegrationHub publishes events but consumes none
/// this slice, so no IIntegrationEventConsumer is registered here.
/// </summary>
public sealed class IntegrationHubModule : IModule
{
    public string Name => "IntegrationHub";
    public string RoadmapPhase => "Phase 9 — Integrations & Mobile";

    public void RegisterServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddDbContext<IntegrationHubDbContext>(options =>
            options.UseNpgsql(configuration.GetConnectionString("Postgres"),
                npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history", "integration_hub")));

        services.AddScoped<IIntegrationConnectorRepository, IntegrationConnectorRepository>();
        services.AddScoped<IConnectorConnectionRepository, ConnectorConnectionRepository>();
        services.AddScoped<IConnectorSyncRunRepository, ConnectorSyncRunRepository>();
        services.AddScoped<IMigrationJobRepository, MigrationJobRepository>();
        services.AddScoped<IMigrationStagingRecordRepository, MigrationStagingRecordRepository>();
        services.AddScoped<IUnitOfWork, UnitOfWork>();

        services.AddModuleApplication(typeof(CreateIntegrationConnectorCommand).Assembly);

        services.AddControllers().AddApplicationPart(typeof(IntegrationHubModule).Assembly);

        // Phase 8 — AI & Integrations: provider-specific connector sync adapters
        // (payment/shipping). Each is registered as a typed HttpClient (standard
        // IHttpClientFactory pattern) plus its IConnectorSyncAdapter registration.
        // AddHttpClient<T>() registers T itself (transient) constructed via the
        // typed-client factory with its HttpClient pre-wired; the IConnectorSyncAdapter
        // registrations below resolve that same instance rather than re-activating T
        // directly (which would fail to satisfy T's HttpClient constructor parameter).
        services.AddHttpClient<RazorpayConnectorSyncAdapter>();
        services.AddHttpClient<StripeConnectorSyncAdapter>();
        services.AddHttpClient<ShiprocketConnectorSyncAdapter>();
        services.AddHttpClient<DelhiveryConnectorSyncAdapter>();
        services.AddHttpClient<ShopifyConnectorSyncAdapter>();
        services.AddScoped<IConnectorSyncAdapter>(sp => sp.GetRequiredService<RazorpayConnectorSyncAdapter>());
        services.AddScoped<IConnectorSyncAdapter>(sp => sp.GetRequiredService<StripeConnectorSyncAdapter>());
        services.AddScoped<IConnectorSyncAdapter>(sp => sp.GetRequiredService<ShiprocketConnectorSyncAdapter>());
        services.AddScoped<IConnectorSyncAdapter>(sp => sp.GetRequiredService<DelhiveryConnectorSyncAdapter>());
        services.AddScoped<IConnectorSyncAdapter>(sp => sp.GetRequiredService<ShopifyConnectorSyncAdapter>());
        // Ondc needs no HttpClient — it's a structural placeholder, never makes an HTTP call (see its own class doc comment).
        services.AddScoped<IConnectorSyncAdapter, OndcConnectorSyncAdapter>();

        // ---- Connector library (Wave 0): SDK runtime, vault, engine, scheduler, connectors ----
        services.AddSingleton<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.ISettingProtector, FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.AesGcmSettingProtector>();
        services.AddSingleton<FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorRateLimiters>();
        services.AddSingleton(new FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorEngineOptions());
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectorRuntimeRepository, FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorRuntimeRepository>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectorContextFactory, FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorContextFactory>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectorSyncEngine, FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorSyncEngine>();
        services.AddHostedService<FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ConnectorScheduler>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime.ChannelOrderDelivery>();
        // Sandbox
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectionTester, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.SandboxConnectionTester>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStreamReader, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.SandboxOrdersReader>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IOrderMapper, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.SandboxOrderMapper>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IWebhookVerifier, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.SandboxWebhookVerifier>();
        // Shopify
        services.AddHttpClient<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyConnectionTester>(c => c.Timeout = TimeSpan.FromSeconds(30));
        services.AddHttpClient<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyOrdersReader>(c => c.Timeout = TimeSpan.FromSeconds(60));
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectionTester>(sp => sp.GetRequiredService<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyConnectionTester>());
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStreamReader>(sp => sp.GetRequiredService<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyOrdersReader>());
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IWebhookVerifier, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyWebhookVerifier>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IOrderMapper, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyOrderMapper>();
        services.AddHttpClient<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyStockPublisher>(c => c.Timeout = TimeSpan.FromSeconds(30));
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStockPublisher>(sp => sp.GetRequiredService<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ShopifyStockPublisher>());
        // Wave 1 "Sell": WooCommerce, Amazon SP-API, Flipkart
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.WooCommerceConnectionTester, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectionTester>(services, 30);
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.WooCommerceOrdersReader, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStreamReader>(services, 60);
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.WooCommerceStockPublisher, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStockPublisher>(services, 30);
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IOrderMapper, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.WooCommerceOrderMapper>();
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IWebhookVerifier, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.WooCommerceWebhookVerifier>();
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.AmazonConnectionTester, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectionTester>(services, 30);
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.AmazonOrdersReader, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStreamReader>(services, 60);
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IOrderMapper, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.AmazonOrderMapper>();
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.FlipkartConnectionTester, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IConnectionTester>(services, 30);
        AddConnectorHttp<FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.FlipkartOrdersReader, FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IStreamReader>(services, 60);
        services.AddScoped<FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.IOrderMapper, FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.FlipkartOrderMapper>();

        services.AddHostedService<OutboxDispatcher<IntegrationHubDbContext>>();
    }

    /// <summary>Registers a connector capability on a typed HttpClient and exposes it as its SDK interface.</summary>
    private static void AddConnectorHttp<TImpl, TService>(IServiceCollection services, int timeoutSeconds)
        where TImpl : class, TService
        where TService : class
    {
        services.AddHttpClient<TImpl>(c => c.Timeout = TimeSpan.FromSeconds(timeoutSeconds));
        services.AddScoped<TService>(sp => sp.GetRequiredService<TImpl>());
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        // Controllers are attribute-routed and mapped once, globally, via
        // endpoints.MapControllers() in the Host.
    }
}
