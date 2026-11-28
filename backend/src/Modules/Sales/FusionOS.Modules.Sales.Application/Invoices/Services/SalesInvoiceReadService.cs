using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Sales.Application.Invoices.Contracts;

namespace FusionOS.Modules.Sales.Application.Invoices.Services;

/// <summary>Implements the cross-module ISalesInvoiceReadService contract (BuildingBlocks.Application) - see its doc comment.</summary>
public sealed class SalesInvoiceReadService : ISalesInvoiceReadService
{
    private readonly IInvoiceRepository _invoiceRepository;

    public SalesInvoiceReadService(IInvoiceRepository invoiceRepository) => _invoiceRepository = invoiceRepository;

    public async Task<IReadOnlyList<IssuedInvoiceSummary>> ListIssuedInvoicesAsync(Guid companyId, CancellationToken cancellationToken = default)
    {
        var invoices = await _invoiceRepository.ListIssuedAsync(companyId, cancellationToken);
        return invoices
            .Select(i => new IssuedInvoiceSummary(i.Id, i.CustomerId, i.TotalAmount, i.InvoiceDate))
            .ToList();
    }
}
