using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Sales.Application.Customers.Contracts;
using FusionOS.Modules.Sales.Application.SalesOrders.Contracts;
using FusionOS.Modules.Sales.Domain.ChannelOrders;
using FusionOS.Modules.Sales.Domain.Customers;
using FusionOS.Modules.Sales.Domain.SalesOrders;

namespace FusionOS.Modules.Sales.Application.ChannelOrders;

/// <summary>
/// Books one connector-delivered channel order as a sales order — the same rules as
/// the file import (<see cref="ImportChannelOrdersCommand"/>): one B2C customer per
/// channel, idempotent per (company, channel, channel order id), optional confirm.
/// Called in-process by Integration Hub connectors (no signed-in user), so it is a
/// plain service rather than a permission-checked MediatR command; the connection's
/// own setup (done by a user holding integration_hub permissions) is the authorisation.
/// </summary>
public sealed class ChannelOrderIntake : IChannelOrderIntake
{
    private readonly IChannelOrderRepository _channelOrders;
    private readonly ISalesOrderRepository _salesOrders;
    private readonly ICustomerRepository _customers;
    private readonly IUnitOfWork _unitOfWork;

    public ChannelOrderIntake(IChannelOrderRepository channelOrders, ISalesOrderRepository salesOrders, ICustomerRepository customers, IUnitOfWork unitOfWork)
    {
        _channelOrders = channelOrders;
        _salesOrders = salesOrders;
        _customers = customers;
        _unitOfWork = unitOfWork;
    }

    public async Task<ChannelOrderSubmissionResult> SubmitAsync(Guid companyId, ChannelOrderSubmission order, CancellationToken cancellationToken = default)
    {
        if (companyId == Guid.Empty) throw new ArgumentException("Company is required.", nameof(companyId));
        var channel = order.Channel?.Trim() ?? string.Empty;
        var orderId = order.ChannelOrderId?.Trim() ?? string.Empty;
        if (channel.Length is 0 or > 50) throw new ArgumentException("Channel must be 1–50 characters.");
        if (orderId.Length is 0 or > 100) throw new ArgumentException("Channel order id must be 1–100 characters.");
        if (order.Lines.Count == 0) throw new ArgumentException($"Order {orderId} has no lines.");
        if (order.Lines.Any(l => l.ProductId == Guid.Empty || l.Quantity <= 0 || l.UnitPrice < 0))
            throw new ArgumentException($"Order {orderId} has a line with a missing product, zero quantity or negative price.");

        var existing = await _channelOrders.GetByChannelOrderIdsAsync(companyId, channel, new[] { orderId }, cancellationToken);
        if (existing.Count > 0) return new ChannelOrderSubmissionResult("Duplicate", existing[0].SalesOrderId);

        var customerCode = ChannelOrderMapping.ChannelCustomerCode(channel);
        var customerId = await _channelOrders.FindCustomerIdByCodeAsync(companyId, customerCode, cancellationToken);
        if (customerId is null)
        {
            var customer = Customer.Create(companyId, $"{channel} customers (B2C)", customerCode);
            await _customers.AddAsync(customer, cancellationToken);
            customerId = customer.Id;
        }

        // Same product on several lines (e.g. split by tax/discount) → one line, weighted price.
        var lines = order.Lines
            .GroupBy(l => l.ProductId)
            .Select(g =>
            {
                var qty = g.Sum(l => l.Quantity);
                var value = g.Sum(l => l.Quantity * l.UnitPrice);
                return new SalesOrderLineInput(g.Key, qty, qty == 0 ? 0 : Math.Round(value / qty, 2));
            })
            .ToList();

        var salesOrder = SalesOrder.Create(companyId, customerId.Value, lines);
        if (order.Confirm) salesOrder.Confirm();
        await _salesOrders.AddAsync(salesOrder, cancellationToken);

        var link = ChannelOrder.Create(companyId, channel, orderId, salesOrder.Id, order.OrderDate,
            Trim(order.BuyerName, 200), Trim(order.ShipToState, 100), Trim(order.ChannelStatus, 50), salesOrder.TotalAmount);
        await _channelOrders.AddAsync(link, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return new ChannelOrderSubmissionResult("Created", salesOrder.Id);
    }

    private static string? Trim(string? value, int max) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim().Length <= max ? value.Trim() : value.Trim()[..max];
}
