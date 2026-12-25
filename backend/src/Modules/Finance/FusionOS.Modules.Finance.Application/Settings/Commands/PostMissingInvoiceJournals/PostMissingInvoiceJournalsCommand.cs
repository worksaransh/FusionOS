using FluentValidation.Results;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.BuildingBlocks.Application.Exceptions;
using FusionOS.Modules.Finance.Application.Accounts.Contracts;
using FusionOS.Modules.Finance.Application.JournalEntries.Contracts;
using FusionOS.Modules.Finance.Application.Receivables.Contracts;
using FusionOS.Modules.Finance.Application.Settings.Contracts;
using FusionOS.Modules.Finance.Domain.JournalEntries;
using MediatR;

namespace FusionOS.Modules.Finance.Application.Settings.Commands.PostMissingInvoiceJournals;

/// <summary>
/// Catch-up for invoices issued while the default AR / sales revenue accounts were
/// blank: InvoiceIssuedConsumer then records the receivable but skips the journal.
/// Posts the same Debit AR / Credit Revenue entry for every such invoice, using the
/// same reference, so it never doubles an invoice that already has its journal.
/// </summary>
public sealed record PostMissingInvoiceJournalsCommand(Guid CompanyId)
    : ICommand<PostMissingInvoiceJournalsResult>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "finance.journal-entry.post" };
    public string EntityType => "JournalEntry";
    public Guid EntityId { get; init; }
    public string Action => "PostedMissingInvoiceJournals";
}

public sealed record PostMissingInvoiceJournalsResult(int Posted, int AlreadyPosted, decimal TotalAmount);

public sealed class PostMissingInvoiceJournalsCommandHandler : IRequestHandler<PostMissingInvoiceJournalsCommand, PostMissingInvoiceJournalsResult>
{
    private readonly IFinanceSettingsRepository _settings;
    private readonly IArLedgerRepository _ledger;
    private readonly IJournalEntryRepository _journals;
    private readonly IUnitOfWork _unitOfWork;

    public PostMissingInvoiceJournalsCommandHandler(IFinanceSettingsRepository settings, IArLedgerRepository ledger, IJournalEntryRepository journals, IUnitOfWork unitOfWork)
    {
        _settings = settings;
        _ledger = ledger;
        _journals = journals;
        _unitOfWork = unitOfWork;
    }

    public async Task<PostMissingInvoiceJournalsResult> Handle(PostMissingInvoiceJournalsCommand request, CancellationToken cancellationToken)
    {
        var settings = await _settings.GetByCompanyIdAsync(request.CompanyId, cancellationToken);
        if (settings?.DefaultArAccountId is not { } arAccountId || settings.DefaultSalesRevenueAccountId is not { } revenueAccountId)
            throw new ValidationException(new[] { new ValidationFailure("settings", "Set the default receivables and sales revenue accounts in Finance settings first.") });

        var posted = 0;
        var already = 0;
        var total = 0m;
        foreach (var charge in await _ledger.ListInvoiceChargesAsync(request.CompanyId, cancellationToken))
        {
            // Must match InvoiceIssuedConsumer's reference exactly.
            var reference = $"Invoice {charge.InvoiceId} issued";
            if (await _journals.ExistsWithReferenceAsync(request.CompanyId, reference, cancellationToken))
            {
                already++;
                continue;
            }

            var lines = new[]
            {
                new JournalEntryLineInput(arAccountId, charge.Amount, 0m, reference),
                new JournalEntryLineInput(revenueAccountId, 0m, charge.Amount, reference),
            };
            var entry = JournalEntry.Create(request.CompanyId, reference, lines);
            entry.Post();
            await _journals.AddAsync(entry, cancellationToken);
            posted++;
            total += charge.Amount;
        }

        if (posted > 0)
            await _unitOfWork.SaveChangesAsync(cancellationToken);

        return new PostMissingInvoiceJournalsResult(posted, already, total);
    }
}
