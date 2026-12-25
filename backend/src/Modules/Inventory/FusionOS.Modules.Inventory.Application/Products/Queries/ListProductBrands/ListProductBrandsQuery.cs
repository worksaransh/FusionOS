using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Application.Products.Contracts;
using MediatR;

namespace FusionOS.Modules.Inventory.Application.Products.Queries.ListProductBrands;

/// <summary>Brand names in use on the company's products — the options for the brand filter.</summary>
public sealed record ListProductBrandsQuery(Guid CompanyId) : IQuery<IReadOnlyList<string>>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "inventory.product.read" };
}

public sealed class ListProductBrandsQueryHandler : IRequestHandler<ListProductBrandsQuery, IReadOnlyList<string>>
{
    private readonly IProductRepository _repository;

    public ListProductBrandsQueryHandler(IProductRepository repository) => _repository = repository;

    public Task<IReadOnlyList<string>> Handle(ListProductBrandsQuery request, CancellationToken cancellationToken) =>
        _repository.ListBrandsAsync(request.CompanyId, cancellationToken);
}
