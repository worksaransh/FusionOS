namespace FusionOS.Modules.Finance.Application.Receivables.Contracts;

public interface IArLedgerRepository
{
    Task AddAsync(Domain.Receivables.ArLedgerEntry entry, CancellationToken cancellationToken = default);

    /// <summary>Every invoice charge (positive entries; payments and credit notes are negative).</summary>
    Task<IReadOnlyList<Domain.Receivables.ArLedgerEntry>> ListInvoiceChargesAsync(Guid companyId, CancellationToken cancellationToken = default);

    Task<decimal> SumAmountAsync(Guid companyId, Guid customerId, CancellationToken cancellationToken = default);

    /// <summary>Net of every charge/payment entry recorded against one specific invoice — used by RecordPaymentCommandHandler to reject a payment that would overpay that invoice.</summary>
    Task<decimal> SumAmountByInvoiceAsync(Guid companyId, Guid invoiceId, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<Domain.Receivables.ArLedgerEntry>> ListAsync(Guid companyId, Guid customerId, int page, int pageSize, CancellationToken cancellationToken = default);

    Task<int> CountAsync(Guid companyId, Guid customerId, CancellationToken cancellationToken = default);

    /// <summary>
    /// One row per invoice that has ever had a ledger entry, net of every
    /// charge/payment recorded against it, with rows whose net balance is
    /// zero (fully paid) excluded — used by the AR aging report (Phase M6,
    /// 2026-07-15). ChargeDate is the earliest entry recorded for that
    /// invoice (its original RecordInvoiceCharge), since Finance has no
    /// cross-module FK to Sales' Invoice.InvoiceDate (03_SYSTEM_ARCHITECTURE.md
    /// §2) — this is an approximation of "days outstanding" computed entirely
    /// from Finance's own data, not a fabricated due date.
    /// </summary>
    Task<IReadOnlyList<(Guid CustomerId, Guid InvoiceId, decimal Balance, DateTimeOffset ChargeDate)>> GetOutstandingInvoiceBalancesAsync(Guid companyId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Backs GetCashFlowStatementReportQuery's Operating-activities
    /// working-capital adjustment (2026-07-22). Sums every entry's Amount
    /// (charges positive, payments/credit notes negative — see
    /// ArLedgerEntry's own doc comment) whose TransactionDate falls within
    /// [dateFrom, dateTo] inclusive — i.e. the net movement in the AR balance
    /// during that period, the same "one repository-owned sum" shape as
    /// SumAmountAsync/SumAmountByInvoiceAsync above. A positive result means
    /// AR grew during the period (revenue recognized but not yet collected in
    /// cash); the caller applies the sign flip for the cash-flow adjustment
    /// itself, same convention IJournalEntryRepository's balance methods use.
    /// </summary>
    Task<decimal> SumAmountInRangeAsync(Guid companyId, DateTimeOffset dateFrom, DateTimeOffset dateTo, CancellationToken cancellationToken = default);

    /// <summary>
    /// Every distinct InvoiceId that has at least one ledger entry (a charge, payment, or
    /// credit note - any of the three implies a charge was recorded first) for this company.
    /// Backs GetArPostingReconciliationQueryHandler's "did this Issued invoice ever actually
    /// get an AR entry" check - see ISalesInvoiceReadService's doc comment for why this check
    /// exists.
    /// </summary>
    Task<IReadOnlySet<Guid>> ListDistinctInvoiceIdsAsync(Guid companyId, CancellationToken cancellationToken = default);
}
