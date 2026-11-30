using FluentAssertions;
using FusionOS.Modules.Sales.Application.ChannelOrders;
using FusionOS.Modules.Sales.Application.Customers.Contracts;
using FusionOS.Modules.Sales.Application.SalesOrders.Contracts;
using FusionOS.Modules.Sales.Domain.ChannelOrders;
using FusionOS.Modules.Sales.Domain.Customers;
using FusionOS.Modules.Sales.Domain.SalesOrders;
using NSubstitute;
using Xunit;

namespace FusionOS.Modules.Sales.Tests.ChannelOrders;

public class ImportChannelOrdersCommandHandlerTests
{
    private readonly Guid _companyId = Guid.NewGuid();
    private readonly IChannelOrderRepository _channelOrders = Substitute.For<IChannelOrderRepository>();
    private readonly ISalesOrderRepository _salesOrders = Substitute.For<ISalesOrderRepository>();
    private readonly ICustomerRepository _customers = Substitute.For<ICustomerRepository>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();

    private ImportChannelOrdersCommandHandler Handler() => new(_channelOrders, _salesOrders, _customers, _unitOfWork);

    private static ChannelOrderInput Order(string id) =>
        new(id, new[] { new ChannelOrderLineInput(Guid.NewGuid(), 2, 50m) }, DateTimeOffset.Parse("2026-11-28T10:15:00+05:30"), "Ravi", "Haryana", "Shipped");

    [Fact]
    public async Task Handle_CreatesChannelCustomerOnFirstUse_AndConfirmsOrders()
    {
        _channelOrders.FindCustomerIdByCodeAsync(_companyId, "AMAZON-B2C", Arg.Any<CancellationToken>()).Returns((Guid?)null);
        _channelOrders.GetByChannelOrderIdsAsync(_companyId, "Amazon", Arg.Any<IReadOnlyCollection<string>>(), Arg.Any<CancellationToken>())
            .Returns(Array.Empty<ChannelOrder>());

        var result = await Handler().Handle(new ImportChannelOrdersCommand(_companyId, "Amazon", new[] { Order("402-1") }, Confirm: true), CancellationToken.None);

        result.Created.Should().Be(1);
        await _customers.Received(1).AddAsync(Arg.Is<Customer>(c => c.Code == "AMAZON-B2C"), Arg.Any<CancellationToken>());
        await _salesOrders.Received(1).AddAsync(Arg.Is<SalesOrder>(s => s.Status == SalesOrderStatus.Confirmed && s.TotalAmount == 100m), Arg.Any<CancellationToken>());
        await _channelOrders.Received(1).AddAsync(
            Arg.Is<ChannelOrder>(o => o.ChannelOrderId == "402-1" && o.ChannelOrderDate == DateTimeOffset.Parse("2026-11-28T04:45:00Z") && o.OrderTotal == 100m),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_SkipsOrdersAlreadyImported()
    {
        var customerId = Guid.NewGuid();
        var existingSo = Guid.NewGuid();
        _channelOrders.FindCustomerIdByCodeAsync(_companyId, "SHOPIFY-B2C", Arg.Any<CancellationToken>()).Returns(customerId);
        _channelOrders.GetByChannelOrderIdsAsync(_companyId, "Shopify", Arg.Any<IReadOnlyCollection<string>>(), Arg.Any<CancellationToken>())
            .Returns(new[] { ChannelOrder.Create(_companyId, "Shopify", "#1001", existingSo, null, null, null, null, 10m) });

        var result = await Handler().Handle(new ImportChannelOrdersCommand(_companyId, "Shopify", new[] { Order("#1001"), Order("#1002") }), CancellationToken.None);

        result.Created.Should().Be(1);
        result.Duplicates.Should().Be(1);
        result.Orders.Single(o => o.ChannelOrderId == "#1001").Should().Match<ChannelOrderImportResult>(o => o.Outcome == "Duplicate" && o.SalesOrderId == existingSo);
        await _customers.DidNotReceive().AddAsync(Arg.Any<Customer>(), Arg.Any<CancellationToken>());
        await _salesOrders.Received(1).AddAsync(Arg.Any<SalesOrder>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public void Validator_RejectsRepeatedOrderIdsInOneRequest()
    {
        var cmd = new ImportChannelOrdersCommand(_companyId, "Amazon", new[] { Order("A-1"), Order("a-1") });
        new ImportChannelOrdersValidator().Validate(cmd).IsValid.Should().BeFalse();
    }

    [Theory]
    [InlineData("Amazon", "AMAZON-B2C")]
    [InlineData("Other / B2B portal", "OTHERB2BPORTAL-B2C")]
    public void ChannelCustomerCode_IsStable(string channel, string expected)
    {
        var order = ChannelOrder.Create(Guid.NewGuid(), channel, "X", Guid.NewGuid(), null, null, null, null, 0m);
        order.Channel.Should().Be(channel);
        typeof(ImportChannelOrdersCommand).Assembly.GetType("FusionOS.Modules.Sales.Application.ChannelOrders.ChannelOrderMapping")!
            .GetMethod("ChannelCustomerCode")!.Invoke(null, new object[] { channel }).Should().Be(expected);
    }
}
