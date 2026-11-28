using FusionOS.BuildingBlocks.Application.Abstractions;

namespace FusionOS.Modules.Finance.Application.Reports.Queries.GetArPostingReconciliation;

/// <summary>
/// Detects an Issued Sales invoice that never produced a corresponding Finance ArLedgerEntry —
/// the failure mode discovered live in this codebase's own testing: InvoiceIssuedConsumer only
/// runs when Sales' InvoiceIssued event actually arrives via the outbox/Kafka pipeline, and if
/// that pipeline is down, an invoice shows "Issued" with zero accounting impact and nothing
/// surfaces an error anywhere. This is the minimum viable safety net for that gap: a query an
/// operator (or a scheduled job, once one exists) can run to find out before a customer's books
/// silently stop reconciling. Read-gated on the same permission as every other Receivables read.
/// </summary>
public sealed record GetArPostingReconciliationQuery(Guid CompanyId) : IQuery<ArPostingReconciliationReportDto>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "finance.receivable.read" };
}

public sealed record UnreconciledInvoiceDto(Guid InvoiceId, Guid CustomerId, decimal TotalAmount, DateTimeOffset InvoiceDate);

public sealed record ArPostingReconciliationReportDto(
    int TotalIssuedInvoices,
    int ReconciledCount,
    int UnreconciledCount,
    IReadOnlyList<UnreconciledInvoiceDto> UnreconciledInvoices);
