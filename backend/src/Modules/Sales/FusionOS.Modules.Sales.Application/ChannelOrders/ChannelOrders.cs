using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Sales.Application.Customers.Contracts;
using FusionOS.Modules.Sales.Application.SalesOrders.Contracts;
using FusionOS.Modules.Sales.Domain.ChannelOrders;
using FusionOS.Modules.Sales.Domain.Customers;
using FusionOS.Modules.Sales.Domain.SalesOrders;
using MediatR;

namespace FusionOS.Modules.Sales.Application.ChannelOrders;

// ---- Contracts ------------------------------------------------------------

public sealed record ChannelOrderLineInput(Guid ProductId, decimal Quantity, decimal UnitPrice);

public sealed record ChannelOrderInput(
    string ChannelOrderId,
    IReadOnlyList<ChannelOrderLineInput> Lines,
    DateTimeOffset? OrderDate = null,
    string? BuyerName = null,
    string? ShipToState = null,
    string? ChannelStatus = null);

public sealed record ChannelOrderImportResult(string ChannelOrderId, string Outcome, Guid? SalesOrderId, string? Message);

public sealed record ImportChannelOrdersResult(int Created, int Duplicates, Guid CustomerId, IReadOnlyList<ChannelOrderImportResult> Orders);

public sealed record ChannelOrderDto(
    Guid Id, string Channel, string ChannelOrderId, Guid SalesOrderId, DateTimeOffset? ChannelOrderDate,
    string? BuyerName, string? ShipToState, string? ChannelStatus, decimal OrderTotal, DateTimeOffset CreatedAt);

public interface IChannelOrderRepository
{
    Task<IReadOnlyList<ChannelOrder>> GetByChannelOrderIdsAsync(Guid companyId, string channel, IReadOnlyCollection<string> channelOrderIds, CancellationToken cancellationToken = default);
    Task AddAsync(ChannelOrder order, CancellationToken cancellationToken = default);
    Task<Guid?> FindCustomerIdByCodeAsync(Guid companyId, string code, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<ChannelOrder>> ListAsync(Guid companyId, string? channel, string? search, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<int> CountAsync(Guid companyId, string? channel, string? search, CancellationToken cancellationToken = default);
}

internal static class ChannelOrderMapping
{
    public static ChannelOrderDto ToDto(this ChannelOrder o) => new(
        o.Id, o.Channel, o.ChannelOrderId, o.SalesOrderId, o.ChannelOrderDate, o.BuyerName, o.ShipToState, o.ChannelStatus, o.OrderTotal, o.CreatedAt);

    /// <summary>Marketplace orders are B2C: one walk-in style customer per channel, e.g. "AMAZON-B2C".</summary>
    public static string ChannelCustomerCode(string channel) =>
        $"{new string(channel.Trim().ToUpperInvariant().Where(char.IsLetterOrDigit).ToArray())}-B2C";
}

// ---- Import ---------------------------------------------------------------

/// <summary>
/// Imports marketplace orders as FusionOS sales orders (Unicommerce-style).
/// Idempotent per (channel, channel order id): orders already imported are
/// reported as duplicates and left untouched. Every order is booked to the
/// channel's B2C customer ("SHOPIFY-B2C" …), created on first use. Product ids
/// are resolved by the caller from the channel SKU mapping.
/// </summary>
public sealed record ImportChannelOrdersCommand(Guid CompanyId, string Channel, IReadOnlyList<ChannelOrderInput> Orders, bool Confirm = false)
    : ICommand<ImportChannelOrdersResult>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => Confirm
        ? new[] { "sales.sales-order.create", "sales.sales-order.confirm" }
        : new[] { "sales.sales-order.create" };
    public string EntityType => nameof(ChannelOrder);
    public Guid EntityId { get; init; }
    public string Action => "Imported";
}

public sealed class ImportChannelOrdersValidator : AbstractValidator<ImportChannelOrdersCommand>
{
    public ImportChannelOrdersValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.Channel).NotEmpty().MaximumLength(50);
        RuleFor(x => x.Orders).NotEmpty().Must(o => o.Count <= 1000).WithMessage("At most 1000 orders per request.");
        RuleForEach(x => x.Orders).ChildRules(o =>
        {
            o.RuleFor(i => i.ChannelOrderId).NotEmpty().MaximumLength(100);
            o.RuleFor(i => i.Lines).NotEmpty();
            o.RuleForEach(i => i.Lines).ChildRules(l =>
            {
                l.RuleFor(x => x.ProductId).NotEmpty();
                l.RuleFor(x => x.Quantity).GreaterThan(0);
                l.RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0);
            });
        });
        RuleFor(x => x.Orders)
            .Must(o => o.GroupBy(i => i.ChannelOrderId.Trim().ToUpperInvariant()).All(g => g.Count() == 1))
            .WithMessage("The same channel order id appears more than once in this request — merge its lines into one order.");
    }
}

public sealed class ImportChannelOrdersCommandHandler : IRequestHandler<ImportChannelOrdersCommand, ImportChannelOrdersResult>
{
    private readonly IChannelOrderRepository _channelOrders;
    private readonly ISalesOrderRepository _salesOrders;
    private readonly ICustomerRepository _customers;
    private readonly IUnitOfWork _unitOfWork;

    public ImportChannelOrdersCommandHandler(IChannelOrderRepository channelOrders, ISalesOrderRepository salesOrders, ICustomerRepository customers, IUnitOfWork unitOfWork)
    {
        _channelOrders = channelOrders;
        _salesOrders = salesOrders;
        _customers = customers;
        _unitOfWork = unitOfWork;
    }

    public async Task<ImportChannelOrdersResult> Handle(ImportChannelOrdersCommand request, CancellationToken cancellationToken)
    {
        var channel = request.Channel.Trim();
        var customerCode = ChannelOrderMapping.ChannelCustomerCode(channel);
        var customerId = await _channelOrders.FindCustomerIdByCodeAsync(request.CompanyId, customerCode, cancellationToken);
        if (customerId is null)
        {
            var customer = Customer.Create(request.CompanyId, $"{channel} customers (B2C)", customerCode);
            await _customers.AddAsync(customer, cancellationToken);
            customerId = customer.Id;
        }

        var ids = request.Orders.Select(o => o.ChannelOrderId.Trim()).ToList();
        var already = (await _channelOrders.GetByChannelOrderIdsAsync(request.CompanyId, channel, ids, cancellationToken))
            .ToDictionary(o => o.ChannelOrderId.ToUpperInvariant());

        var results = new List<ChannelOrderImportResult>(request.Orders.Count);
        var created = 0;
        foreach (var input in request.Orders)
        {
            var orderId = input.ChannelOrderId.Trim();
            if (already.TryGetValue(orderId.ToUpperInvariant(), out var existing))
            {
                results.Add(new ChannelOrderImportResult(orderId, "Duplicate", existing.SalesOrderId, "Already imported"));
                continue;
            }

            var lines = input.Lines.Select(l => new SalesOrderLineInput(l.ProductId, l.Quantity, l.UnitPrice)).ToList();
            var salesOrder = SalesOrder.Create(request.CompanyId, customerId.Value, lines);
            if (request.Confirm) salesOrder.Confirm();
            await _salesOrders.AddAsync(salesOrder, cancellationToken);

            var link = ChannelOrder.Create(request.CompanyId, channel, orderId, salesOrder.Id, input.OrderDate,
                input.BuyerName, input.ShipToState, input.ChannelStatus, salesOrder.TotalAmount);
            await _channelOrders.AddAsync(link, cancellationToken);

            results.Add(new ChannelOrderImportResult(orderId, "Created", salesOrder.Id, null));
            created++;
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return new ImportChannelOrdersResult(created, results.Count - created, customerId.Value, results);
    }
}

// ---- List -----------------------------------------------------------------

public sealed record ListChannelOrdersQuery(Guid CompanyId, string? Channel = null, string? Search = null, int Page = 1, int PageSize = 25)
    : IQuery<PagedResult<ChannelOrderDto>>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "sales.sales-order.read" };
}

public sealed class ListChannelOrdersQueryHandler : IRequestHandler<ListChannelOrdersQuery, PagedResult<ChannelOrderDto>>
{
    private readonly IChannelOrderRepository _channelOrders;

    public ListChannelOrdersQueryHandler(IChannelOrderRepository channelOrders) => _channelOrders = channelOrders;

    public async Task<PagedResult<ChannelOrderDto>> Handle(ListChannelOrdersQuery request, CancellationToken cancellationToken)
    {
        var page = Math.Max(1, request.Page);
        var size = Math.Clamp(request.PageSize, 1, 1000);
        var rows = await _channelOrders.ListAsync(request.CompanyId, request.Channel, request.Search, page, size, cancellationToken);
        var total = await _channelOrders.CountAsync(request.CompanyId, request.Channel, request.Search, cancellationToken);
        return new PagedResult<ChannelOrderDto>(rows.Select(r => r.ToDto()).ToList(), page, size, total);
    }
}
