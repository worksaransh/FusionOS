using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Procurement.Application.Suppliers.Contracts;
using MediatR;

namespace FusionOS.Modules.Procurement.Application.Suppliers.Commands.SetSupplierGst;

/// <summary>Sets a supplier's GSTIN (needed for input-tax-credit / GSTR-2B reconciliation) or just their state.</summary>
public sealed record SetSupplierGstCommand(Guid CompanyId, Guid SupplierId, string? Gstin, string? StateCode)
    : ICommand<SupplierDto>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "procurement.supplier.update" };
    public string EntityType => nameof(Domain.Suppliers.Supplier);
    public Guid EntityId => SupplierId;
    public string Action => "GstUpdated";
}

public sealed class SetSupplierGstValidator : AbstractValidator<SetSupplierGstCommand>
{
    public SetSupplierGstValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.SupplierId).NotEmpty();
        RuleFor(x => x.Gstin).Must(g => string.IsNullOrWhiteSpace(g) || FusionOS.SharedKernel.Gst.IndianGst.IsValidGstin(g))
            .WithMessage(x => FusionOS.SharedKernel.Gst.IndianGst.ValidateGstin(x.Gstin) ?? "Invalid GSTIN.");
        RuleFor(x => x.StateCode).Must(s => string.IsNullOrWhiteSpace(s) || FusionOS.SharedKernel.Gst.IndianGst.IsValidStateCode(s.Trim().PadLeft(2, '0')))
            .WithMessage("Not a valid GST state code.");
    }
}

public sealed class SetSupplierGstCommandHandler : IRequestHandler<SetSupplierGstCommand, SupplierDto>
{
    private readonly ISupplierRepository _repository;
    private readonly IUnitOfWork _unitOfWork;

    public SetSupplierGstCommandHandler(ISupplierRepository repository, IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
    }

    public async Task<SupplierDto> Handle(SetSupplierGstCommand request, CancellationToken cancellationToken)
    {
        var s = await _repository.GetByIdAsync(request.CompanyId, request.SupplierId, cancellationToken)
            ?? throw new KeyNotFoundException($"Supplier '{request.SupplierId}' was not found.");
        s.SetGstRegistration(request.Gstin, request.StateCode);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return new SupplierDto(s.Id, s.Name, s.Code, s.ContactEmail, s.ContactPhone, s.IsActive, s.CreatedAt, s.Gstin, s.StateCode);
    }
}
