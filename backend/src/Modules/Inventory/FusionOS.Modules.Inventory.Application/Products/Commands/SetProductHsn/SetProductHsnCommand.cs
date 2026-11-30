using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Application.Products.Contracts;
using MediatR;

namespace FusionOS.Modules.Inventory.Application.Products.Commands.SetProductHsn;

public sealed record ProductHsnDto(Guid ProductId, string Sku, string? HsnCode);

public sealed record ProductHsnInput(Guid ProductId, string? HsnCode);

/// <summary>Sets HSN/SAC codes on one or many products (bulk, for SAP/Excel back-fill).</summary>
public sealed record SetProductHsnCommand(Guid CompanyId, IReadOnlyList<ProductHsnInput> Items)
    : ICommand<IReadOnlyList<ProductHsnDto>>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "inventory.product.update" };
    public string EntityType => nameof(Domain.Products.Product);
    public Guid EntityId { get; init; }
    public string Action => "HsnUpdated";
}

public sealed class SetProductHsnValidator : AbstractValidator<SetProductHsnCommand>
{
    public SetProductHsnValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.Items).NotEmpty().Must(i => i.Count <= 2000);
        RuleForEach(x => x.Items).ChildRules(i =>
        {
            i.RuleFor(v => v.ProductId).NotEmpty();
            i.RuleFor(v => v.HsnCode).Must(h => string.IsNullOrWhiteSpace(h) || FusionOS.SharedKernel.Gst.IndianGst.IsValidHsn(h))
                .WithMessage("HSN/SAC code must be 4, 6 or 8 digits.");
        });
    }
}

public sealed class SetProductHsnCommandHandler : IRequestHandler<SetProductHsnCommand, IReadOnlyList<ProductHsnDto>>
{
    private readonly IProductRepository _products;
    private readonly IUnitOfWork _unitOfWork;

    public SetProductHsnCommandHandler(IProductRepository products, IUnitOfWork unitOfWork)
    {
        _products = products;
        _unitOfWork = unitOfWork;
    }

    public async Task<IReadOnlyList<ProductHsnDto>> Handle(SetProductHsnCommand request, CancellationToken cancellationToken)
    {
        var result = new List<ProductHsnDto>(request.Items.Count);
        foreach (var item in request.Items)
        {
            var p = await _products.GetByIdAsync(item.ProductId, cancellationToken);
            if (p is null || p.CompanyId != request.CompanyId)
                throw new KeyNotFoundException($"Product '{item.ProductId}' was not found.");
            p.SetHsnCode(item.HsnCode);
            result.Add(new ProductHsnDto(p.Id, p.Sku, p.HsnCode));
        }
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return result;
    }
}
