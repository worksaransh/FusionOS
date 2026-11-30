using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using FusionOS.Modules.Inventory.Application.Products.Contracts;
using FusionOS.Modules.Inventory.Domain.Channels;
using MediatR;

namespace FusionOS.Modules.Inventory.Application.Channels.Commands.DeactivateChannelListing;

/// <summary>Unmaps a channel SKU (soft — status becomes Inactive; never deleted).</summary>
public sealed record DeactivateChannelListingCommand(Guid CompanyId, Guid ChannelListingId)
    : ICommand<ChannelListingDto>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "inventory.product.update" };
    public string EntityType => nameof(ChannelListing);
    public Guid EntityId => ChannelListingId;
    public string Action => "Deactivated";
}

public sealed class DeactivateChannelListingValidator : AbstractValidator<DeactivateChannelListingCommand>
{
    public DeactivateChannelListingValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.ChannelListingId).NotEmpty();
    }
}

public sealed class DeactivateChannelListingCommandHandler : IRequestHandler<DeactivateChannelListingCommand, ChannelListingDto>
{
    private readonly IChannelListingRepository _listings;
    private readonly IUnitOfWork _unitOfWork;

    public DeactivateChannelListingCommandHandler(IChannelListingRepository listings, IUnitOfWork unitOfWork)
    {
        _listings = listings;
        _unitOfWork = unitOfWork;
    }

    public async Task<ChannelListingDto> Handle(DeactivateChannelListingCommand request, CancellationToken cancellationToken)
    {
        var listing = await _listings.GetByIdAsync(request.CompanyId, request.ChannelListingId, cancellationToken)
            ?? throw new KeyNotFoundException($"Channel listing '{request.ChannelListingId}' was not found.");
        listing.Deactivate();
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return listing.ToDto();
    }
}
