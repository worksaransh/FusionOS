using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Sales.Application.Customers.Contracts;
using MediatR;

namespace FusionOS.Modules.Sales.Application.Customers.Commands.SetCustomerGst;

/// <summary>Sets a customer's GSTIN (B2B) or, for unregistered buyers, just their state (B2C place of supply).</summary>
public sealed record SetCustomerGstCommand(Guid CompanyId, Guid CustomerId, string? Gstin, string? StateCode)
    : ICommand<CustomerDto>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "sales.customer.update" };
    public string EntityType => nameof(Domain.Customers.Customer);
    public Guid EntityId => CustomerId;
    public string Action => "GstUpdated";
}

public sealed class SetCustomerGstValidator : AbstractValidator<SetCustomerGstCommand>
{
    public SetCustomerGstValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.CustomerId).NotEmpty();
        RuleFor(x => x.Gstin).Must(g => string.IsNullOrWhiteSpace(g) || FusionOS.SharedKernel.Gst.IndianGst.IsValidGstin(g))
            .WithMessage(x => FusionOS.SharedKernel.Gst.IndianGst.ValidateGstin(x.Gstin) ?? "Invalid GSTIN.");
        RuleFor(x => x.StateCode).Must(s => string.IsNullOrWhiteSpace(s) || FusionOS.SharedKernel.Gst.IndianGst.IsValidStateCode(s.Trim().PadLeft(2, '0')))
            .WithMessage("Not a valid GST state code.");
    }
}

public sealed class SetCustomerGstCommandHandler : IRequestHandler<SetCustomerGstCommand, CustomerDto>
{
    private readonly ICustomerRepository _repository;
    private readonly IUnitOfWork _unitOfWork;

    public SetCustomerGstCommandHandler(ICustomerRepository repository, IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
    }

    public async Task<CustomerDto> Handle(SetCustomerGstCommand request, CancellationToken cancellationToken)
    {
        var c = await _repository.GetByIdAsync(request.CompanyId, request.CustomerId, cancellationToken)
            ?? throw new KeyNotFoundException($"Customer '{request.CustomerId}' was not found.");
        c.SetGstRegistration(request.Gstin, request.StateCode);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return new CustomerDto(c.Id, c.Name, c.Code, c.ContactEmail, c.CreditLimit, c.IsActive, c.CreatedAt, c.PriceListId, c.Gstin, c.StateCode);
    }
}
