using FluentAssertions;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Sales.Application.ChannelOrders;
using FusionOS.Modules.Sales.Application.Customers.Contracts;
using FusionOS.Modules.Sales.Application.SalesOrders.Contracts;
using FusionOS.Modules.Sales.Domain.ChannelOrders;
using FusionOS.Modules.Sales.Domain.Customers;
using FusionOS.Modules.Sales.Domain.SalesOrders;
using NSubstitute;
using Xunit;

namespace FusionOS.Modules.Sales.Tests.ChannelOrders;

public class ChannelOrderIntakeTests
{
    private readonly Guid _companyId = Guid.NewGuid();
    private readonly IChannelOrderRepository _channelOrders = Substitute.For<IChannelOrderRepository>();
    private readonly ISalesOrderRepository _salesOrders = Substitute.For<ISalesOrderRepository>();
    private readonly ICustomerRepository _customers = Substitute.For<ICustomerRepository>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();

    private ChannelOrderIntake Intake() => new(_channelOrders, _salesOrders, _customers, _unitOfWork);

    [Fact]
    public async Task Submit_CreatesDraftOrder_MergingRepeatedProducts()
    {
        var product = Guid.NewGuid();
        _channelOrders.GetByChannelOrderIdsAsync(_companyId, "Shopify", Arg.Any<IReadOnlyCollection<string>>(), Arg.Any<CancellationToken>()).Returns(Array.Empty<ChannelOrder>());
        _channelOrders.FindCustomerIdByCodeAsync(_companyId, "SHOPIFY-B2C", Arg.Any<CancellationToken>()).Returns(Guid.NewGuid());

        var result = await Intake().SubmitAsync(_companyId, new ChannelOrderSubmission("Shopify", "#1001",
            [new ChannelOrderLine(product, 1, 100m), new ChannelOrderLine(product, 1, 80m)],
            DateTimeOffset.Parse("2026-12-20T10:00:00Z"), "Asha", "Maharashtra", "paid", Confirm: false));

        result.Outcome.Should().Be("Created");
        await _salesOrders.Received(1).AddAsync(
            Arg.Is<SalesOrder>(s => s.Status == SalesOrderStatus.Draft && s.Lines.Count == 1 && s.TotalAmount == 180m),
            Arg.Any<CancellationToken>());
        await _channelOrders.Received(1).AddAsync(Arg.Is<ChannelOrder>(o => o.ChannelOrderId == "#1001" && o.ShipToState == "Maharashtra"), Arg.Any<CancellationToken>());
        await _unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Submit_IsIdempotentPerChannelOrder()
    {
        var existing = ChannelOrder.Create(_companyId, "Amazon", "402-1", Guid.NewGuid(), null, null, null, null, 10m);
        _channelOrders.GetByChannelOrderIdsAsync(_companyId, "Amazon", Arg.Any<IReadOnlyCollection<string>>(), Arg.Any<CancellationToken>()).Returns(new[] { existing });

        var result = await Intake().SubmitAsync(_companyId, new ChannelOrderSubmission("Amazon", "402-1",
            [new ChannelOrderLine(Guid.NewGuid(), 1, 10m)], null, null, null, null, Confirm: true));

        result.Should().Be(new ChannelOrderSubmissionResult("Duplicate", existing.SalesOrderId));
        await _salesOrders.DidNotReceive().AddAsync(Arg.Any<SalesOrder>(), Arg.Any<CancellationToken>());
        await _customers.DidNotReceive().AddAsync(Arg.Any<Customer>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Submit_RejectsEmptyOrBadLines()
    {
        var empty = () => Intake().SubmitAsync(_companyId, new ChannelOrderSubmission("Amazon", "X", [], null, null, null, null, false));
        await empty.Should().ThrowAsync<ArgumentException>();
        var zero = () => Intake().SubmitAsync(_companyId, new ChannelOrderSubmission("Amazon", "X", [new ChannelOrderLine(Guid.NewGuid(), 0, 1m)], null, null, null, null, false));
        await zero.Should().ThrowAsync<ArgumentException>();
    }
}
