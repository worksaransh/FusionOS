using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Finance.Application.Receivables.Contracts;
using MediatR;

namespace FusionOS.Modules.Finance.Application.Reports.Queries.GetArPostingReconciliation;

public sealed class GetArPostingReconciliationQueryHandler : IRequestHandler<GetArPostingReconciliationQuery, ArPostingReconciliationReportDto>
{
    private readonly ISalesInvoiceReadService _salesInvoiceReadService;
    private readonly IArLedgerRepository _arLedgerRepository;

    public GetArPostingReconciliationQueryHandler(ISalesInvoiceReadService salesInvoiceReadService, IArLedgerRepository arLedgerRepository)
    {
        _salesInvoiceReadService = salesInvoiceReadService;
        _arLedgerRepository = arLedgerRepository;
    }

    public async Task<ArPostingReconciliationReportDto> Handle(GetArPostingReconciliationQuery request, CancellationToken cancellationToken)
    {
        var issuedInvoices = await _salesInvoiceReadService.ListIssuedInvoicesAsync(request.CompanyId, cancellationToken);
        var chargedInvoiceIds = await _arLedgerRepository.ListDistinctInvoiceIdsAsync(request.CompanyId, cancellationToken);

        var unreconciled = issuedInvoices
            .Where(i => !chargedInvoiceIds.Contains(i.InvoiceId))
            .Select(i => new UnreconciledInvoiceDto(i.InvoiceId, i.CustomerId, i.TotalAmount, i.InvoiceDate))
            .OrderBy(i => i.InvoiceDate)
            .ToList();

        return new ArPostingReconciliationReportDto(
            TotalIssuedInvoices: issuedInvoices.Count,
            ReconciledCount: issuedInvoices.Count - unreconciled.Count,
            UnreconciledCount: unreconciled.Count,
            UnreconciledInvoices: unreconciled);
    }
}
