namespace FusionOS.BuildingBlocks.Application.Abstractions;

/// <summary>
/// Cross-module read-only view of Sales' Issued invoices, published here (rather than in the
/// Sales module) so any module can take a dependency on the abstraction without referencing
/// Sales.Application directly - same shape as ISegregationOfDutiesService, whose doc comment
/// explains the pattern in full. The concrete implementation
/// (FusionOS.Modules.Sales.Application.Invoices.Services.SalesInvoiceReadService) is registered
/// once in SalesModule.RegisterServices.
///
/// Built specifically to close a real, discovered gap: Finance's InvoiceIssuedConsumer only
/// posts an ArLedgerEntry when Sales' InvoiceIssued event actually arrives via the outbox/Kafka
/// pipeline. If that pipeline is down, an invoice shows "Issued" with zero accounting impact and
/// nothing surfaces an error anywhere. Finance's GetArPostingReconciliationQuery uses this
/// service to compare "invoices Sales says are Issued" against "invoices Finance actually has a
/// ledger entry for" and report the difference.
/// </summary>
public interface ISalesInvoiceReadService
{
    Task<IReadOnlyList<IssuedInvoiceSummary>> ListIssuedInvoicesAsync(Guid companyId, CancellationToken cancellationToken = default);
}

/// <summary>InvoiceDate stands in for "when it was issued" - Invoice has no dedicated IssuedAt
/// timestamp, same documented approximation ArLedgerEntry.ChargeDate already uses elsewhere for
/// this exact cross-module reason (Finance has no FK into Sales' Invoice table).</summary>
public sealed record IssuedInvoiceSummary(Guid InvoiceId, Guid CustomerId, decimal TotalAmount, DateTimeOffset InvoiceDate);
