using FluentAssertions;
using FusionOS.BuildingBlocks.EventBus;
using FusionOS.BuildingBlocks.Infrastructure.Persistence;
using FusionOS.SharedKernel.Events;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace FusionOS.Modules.IntegrationHub.Tests.EventBus;

public class InProcessEventBusTests
{
    private sealed class Log
    {
        public List<(string Consumer, Guid EventId, Guid CompanyId, string Payload)> Calls { get; } = new();
    }

    private sealed class StockConsumer(Log log) : IIntegrationEventConsumer
    {
        public string EventType => "GoodsReceiptLineReceived";
        public Task HandleAsync(Guid eventId, Guid companyId, string payloadJson, CancellationToken cancellationToken)
        {
            log.Calls.Add((nameof(StockConsumer), eventId, companyId, payloadJson));
            return Task.CompletedTask;
        }
    }

    private sealed class QualityConsumer(Log log) : IIntegrationEventConsumer
    {
        public string EventType => "GoodsReceiptLineReceived";
        public Task HandleAsync(Guid eventId, Guid companyId, string payloadJson, CancellationToken cancellationToken)
        {
            log.Calls.Add((nameof(QualityConsumer), eventId, companyId, payloadJson));
            return Task.CompletedTask;
        }
    }

    private sealed class LedgerConsumer(Log log) : IIntegrationEventConsumer
    {
        public string EventType => "InvoiceIssued";
        public Task HandleAsync(Guid eventId, Guid companyId, string payloadJson, CancellationToken cancellationToken)
        {
            log.Calls.Add((nameof(LedgerConsumer), eventId, companyId, payloadJson));
            if (payloadJson.Contains("boom")) throw new InvalidOperationException("Finance settings missing");
            return Task.CompletedTask;
        }
    }

    private static (InProcessEventBus Bus, Log Log) Build()
    {
        var log = new Log();
        var services = new ServiceCollection();
        services.AddSingleton(log);
        services.AddScoped<IIntegrationEventConsumer, StockConsumer>();
        services.AddScoped<IIntegrationEventConsumer, QualityConsumer>();
        services.AddScoped<IIntegrationEventConsumer, LedgerConsumer>();
        var provider = services.BuildServiceProvider();
        return (new InProcessEventBus(provider.GetRequiredService<IServiceScopeFactory>(), NullLogger<InProcessEventBus>.Instance), log);
    }

    [Fact]
    public async Task Delivers_ToEveryConsumerOfTheEventType_Only()
    {
        var (bus, log) = Build();
        var eventId = Guid.NewGuid();
        var company = Guid.NewGuid();

        await bus.PublishRawAsync("GoodsReceiptLineReceived", company, eventId, DateTimeOffset.UtcNow, "{\"Quantity\":5}");

        log.Calls.Select(c => c.Consumer).Should().BeEquivalentTo(nameof(StockConsumer), nameof(QualityConsumer));
        log.Calls.Should().OnlyContain(c => c.EventId == eventId && c.CompanyId == company && c.Payload == "{\"Quantity\":5}");
    }

    [Fact]
    public async Task EventsWithoutConsumers_AreAcceptedSilently()
    {
        var (bus, log) = Build();
        await bus.PublishRawAsync("ProductCreated", Guid.NewGuid(), Guid.NewGuid(), DateTimeOffset.UtcNow, "{}");
        log.Calls.Should().BeEmpty();
    }

    [Fact]
    public async Task ConsumerFailure_SurfacesAsHandlingException_NamingTheConsumer()
    {
        var (bus, _) = Build();
        var act = () => bus.PublishRawAsync("InvoiceIssued", Guid.NewGuid(), Guid.NewGuid(), DateTimeOffset.UtcNow, "{\"x\":\"boom\"}");
        var ex = (await act.Should().ThrowAsync<IntegrationEventHandlingException>()).Which;
        ex.Consumer.Should().Be(nameof(LedgerConsumer));
        ex.Message.Should().Contain("Finance settings missing");
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData("", false)]
    [InlineData("InProcess", false)]
    [InlineData("kafka", true)]
    [InlineData(" Kafka ", true)]
    public void Transport_DefaultsToInProcess(string? transport, bool kafka) =>
        new EventBusOptions { Transport = transport! }.UseKafka.Should().Be(kafka);
}

public class ProcessedEventStoreRoutingTests
{
    private sealed class FakeStore : IProcessedIntegrationEventStore
    {
        public HashSet<Guid> Marked { get; } = new();
        public Task<bool> HasProcessedAsync(Guid eventId, CancellationToken cancellationToken = default) => Task.FromResult(Marked.Contains(eventId));
        public void MarkProcessed(Guid eventId, string eventType) => Marked.Add(eventId);
    }

    /// <summary>Idempotent consumer, as every module's consumers are written.</summary>
    private sealed class CountingConsumer(IProcessedIntegrationEventStore processed, List<Guid> applied) : IIntegrationEventConsumer
    {
        public string EventType => "InvoiceIssued";
        public async Task HandleAsync(Guid eventId, Guid companyId, string payloadJson, CancellationToken cancellationToken)
        {
            if (await processed.HasProcessedAsync(eventId, cancellationToken)) return;
            applied.Add(eventId);
            processed.MarkProcessed(eventId, EventType);
        }
    }

    [Fact]
    public void ModuleName_ComesFromNamespace()
    {
        IntegrationEventScope.ModuleOf(typeof(InProcessEventBusTests)).Should().Be("IntegrationHub");
        IntegrationEventScope.ModuleOf(typeof(string)).Should().BeNull();
    }

    [Fact]
    public async Task ConsumerUsesItsOwnModulesLedger_SoRedeliveryIsIgnored()
    {
        var own = new FakeStore();
        var other = new FakeStore();
        var applied = new List<Guid>();
        var services = new ServiceCollection();
        services.AddKeyedSingleton<IProcessedIntegrationEventStore>("IntegrationHub", own);
        services.AddKeyedSingleton<IProcessedIntegrationEventStore>("Finance", other); // registered last, used to win
        services.AddRoutedProcessedIntegrationEventStore();
        services.AddSingleton(applied);
        services.AddScoped<IIntegrationEventConsumer, CountingConsumer>();
        var bus = new InProcessEventBus(services.BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), NullLogger<InProcessEventBus>.Instance);

        var id = Guid.NewGuid();
        await bus.PublishRawAsync("InvoiceIssued", Guid.NewGuid(), id, DateTimeOffset.UtcNow, "{}");
        await bus.PublishRawAsync("InvoiceIssued", Guid.NewGuid(), id, DateTimeOffset.UtcNow, "{}"); // redelivery

        applied.Should().ContainSingle();
        own.Marked.Should().Contain(id);
        other.Marked.Should().BeEmpty();
    }
}

public class OutboxRetryTests
{
    [Fact]
    public void ConsumerFailures_AreCounted_ThenParkedAsDeadLetter()
    {
        var message = OutboxMessage.Create("InvoiceIssued", Guid.NewGuid(), "{}");
        for (var i = 1; i < OutboxMessageRetry.MaxAttempts; i++)
        {
            message.MarkHandlingFailed("Finance settings missing");
            message.Error.Should().StartWith($"[attempt {i}]");
            message.IsDeadLettered.Should().BeFalse();
        }

        message.MarkHandlingFailed("Finance settings missing");
        message.IsDeadLettered.Should().BeTrue();
        message.Error.Should().Contain("after 5 attempts").And.Contain("Finance settings missing");
        message.ProcessedOn.Should().BeNull("parked, not lost — it can be requeued");

        message.Requeue();
        message.IsDeadLettered.Should().BeFalse();
        OutboxMessageRetry.Attempts(message.Error).Should().Be(0);
    }

    [Fact]
    public void BrokerFailures_AreNotCounted()
    {
        var message = OutboxMessage.Create("InvoiceIssued", Guid.NewGuid(), "{}");
        for (var i = 0; i < 10; i++) message.MarkFailed("Local: Message timed out");
        message.IsDeadLettered.Should().BeFalse();
        OutboxMessageRetry.Attempts(message.Error).Should().Be(0);
    }
}
