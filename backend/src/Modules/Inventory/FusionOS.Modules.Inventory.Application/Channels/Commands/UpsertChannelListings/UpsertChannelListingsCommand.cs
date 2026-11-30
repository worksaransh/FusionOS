using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using FusionOS.Modules.Inventory.Application.Products.Contracts;
using FusionOS.Modules.Inventory.Domain.Channels;
using MediatR;

namespace FusionOS.Modules.Inventory.Application.Channels.Commands.UpsertChannelListings;

/// <summary>
/// Creates or updates channel SKU mappings in one call, keyed by
/// (channel, channel SKU) — used both for a single mapping and for bulk
/// imports/auto-matching from the SKU Mapping screen. Every product id is
/// checked to belong to the company before anything is saved.
/// </summary>
public sealed record UpsertChannelListingsCommand(Guid CompanyId, IReadOnlyList<ChannelListingInput> Listings)
    : ICommand<UpsertChannelListingsResult>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "inventory.product.update" };
    public string EntityType => nameof(ChannelListing);
    public Guid EntityId { get; init; }
    public string Action => "Upserted";
}

public sealed class UpsertChannelListingsValidator : AbstractValidator<UpsertChannelListingsCommand>
{
    public UpsertChannelListingsValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.Listings).NotEmpty().Must(l => l.Count <= 2000).WithMessage("At most 2000 listings per request.");
        RuleForEach(x => x.Listings).ChildRules(l =>
        {
            l.RuleFor(i => i.Channel).NotEmpty().MaximumLength(50);
            l.RuleFor(i => i.ChannelSku).NotEmpty().MaximumLength(100);
            l.RuleFor(i => i.ProductId).NotEmpty();
            l.RuleFor(i => i.ChannelProductId).MaximumLength(100);
            l.RuleFor(i => i.Title).MaximumLength(300);
            l.RuleFor(i => i.SellingPrice).GreaterThanOrEqualTo(0).When(i => i.SellingPrice.HasValue);
            l.RuleFor(i => i.Mrp).GreaterThanOrEqualTo(0).When(i => i.Mrp.HasValue);
        });
        RuleFor(x => x.Listings)
            .Must(l => l.GroupBy(i => (i.Channel.Trim().ToUpperInvariant(), i.ChannelSku.Trim().ToUpperInvariant())).All(g => g.Count() == 1))
            .WithMessage("The same channel SKU appears more than once in this request.");
    }
}

public sealed class UpsertChannelListingsCommandHandler : IRequestHandler<UpsertChannelListingsCommand, UpsertChannelListingsResult>
{
    private readonly IChannelListingRepository _listings;
    private readonly IProductRepository _products;
    private readonly IUnitOfWork _unitOfWork;

    public UpsertChannelListingsCommandHandler(IChannelListingRepository listings, IProductRepository products, IUnitOfWork unitOfWork)
    {
        _listings = listings;
        _products = products;
        _unitOfWork = unitOfWork;
    }

    public async Task<UpsertChannelListingsResult> Handle(UpsertChannelListingsCommand request, CancellationToken cancellationToken)
    {
        foreach (var productId in request.Listings.Select(l => l.ProductId).Distinct())
        {
            var product = await _products.GetByIdAsync(productId, cancellationToken);
            if (product is null || product.CompanyId != request.CompanyId)
            {
                throw new BuildingBlocks.Application.Exceptions.ValidationException(new[]
                {
                    new FluentValidation.Results.ValidationFailure("ProductId", $"Product {productId} was not found in this company."),
                });
            }
        }

        var keys = request.Listings.Select(l => (l.Channel.Trim(), l.ChannelSku.Trim())).ToList();
        var existing = (await _listings.GetByKeysAsync(request.CompanyId, keys, cancellationToken))
            .ToDictionary(l => (l.Channel.ToUpperInvariant(), l.ChannelSku.ToUpperInvariant()));

        var created = 0;
        var updated = 0;
        var result = new List<ChannelListing>(request.Listings.Count);
        foreach (var input in request.Listings)
        {
            var key = (input.Channel.Trim().ToUpperInvariant(), input.ChannelSku.Trim().ToUpperInvariant());
            if (existing.TryGetValue(key, out var listing))
            {
                // Fields left out of the request keep their stored value; send "" to clear a text field.
                listing.Update(
                    input.ProductId,
                    input.ChannelProductId ?? listing.ChannelProductId,
                    input.Title ?? listing.Title,
                    input.SellingPrice ?? listing.SellingPrice,
                    input.Mrp ?? listing.Mrp,
                    input.Status ?? listing.Status);
                updated++;
            }
            else
            {
                listing = ChannelListing.Create(request.CompanyId, input.Channel, input.ChannelSku, input.ProductId,
                    input.ChannelProductId, input.Title, input.SellingPrice, input.Mrp, input.Status);
                await _listings.AddAsync(listing, cancellationToken);
                created++;
            }
            result.Add(listing);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return new UpsertChannelListingsResult(created, updated, result.Select(l => l.ToDto()).ToList());
    }
}
