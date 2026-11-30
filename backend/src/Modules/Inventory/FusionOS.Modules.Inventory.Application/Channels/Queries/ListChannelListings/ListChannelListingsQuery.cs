using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using MediatR;

namespace FusionOS.Modules.Inventory.Application.Channels.Queries.ListChannelListings;

public sealed record ListChannelListingsQuery(Guid CompanyId, string? Channel = null, Guid? ProductId = null, string? Search = null, int Page = 1, int PageSize = 25)
    : IQuery<PagedResult<ChannelListingDto>>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "inventory.product.read" };
}

public sealed class ListChannelListingsQueryHandler : IRequestHandler<ListChannelListingsQuery, PagedResult<ChannelListingDto>>
{
    private readonly IChannelListingRepository _listings;

    public ListChannelListingsQueryHandler(IChannelListingRepository listings) => _listings = listings;

    public async Task<PagedResult<ChannelListingDto>> Handle(ListChannelListingsQuery request, CancellationToken cancellationToken)
    {
        var page = Math.Max(1, request.Page);
        var pageSize = Math.Clamp(request.PageSize, 1, 1000);
        var rows = await _listings.ListAsync(request.CompanyId, request.Channel, request.ProductId, request.Search, page, pageSize, cancellationToken);
        var total = await _listings.CountAsync(request.CompanyId, request.Channel, request.ProductId, request.Search, cancellationToken);
        return new PagedResult<ChannelListingDto>(rows.Select(r => r.ToDto()).ToList(), page, pageSize, total);
    }
}
