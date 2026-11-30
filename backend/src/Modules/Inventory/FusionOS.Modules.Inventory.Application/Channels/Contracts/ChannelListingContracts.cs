using FusionOS.Modules.Inventory.Domain.Channels;

namespace FusionOS.Modules.Inventory.Application.Channels.Contracts;

public sealed record ChannelListingDto(
    Guid Id,
    string Channel,
    string ChannelSku,
    Guid ProductId,
    string? ChannelProductId,
    string? Title,
    decimal? SellingPrice,
    decimal? Mrp,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? UpdatedAt);

public sealed record ChannelListingInput(
    string Channel,
    string ChannelSku,
    Guid ProductId,
    string? ChannelProductId = null,
    string? Title = null,
    decimal? SellingPrice = null,
    decimal? Mrp = null,
    string? Status = null);

public sealed record UpsertChannelListingsResult(int Created, int Updated, IReadOnlyList<ChannelListingDto> Listings);

public interface IChannelListingRepository
{
    Task<IReadOnlyList<ChannelListing>> GetByKeysAsync(Guid companyId, IReadOnlyCollection<(string Channel, string ChannelSku)> keys, CancellationToken cancellationToken = default);
    Task<ChannelListing?> GetByIdAsync(Guid companyId, Guid id, CancellationToken cancellationToken = default);
    Task AddAsync(ChannelListing listing, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<ChannelListing>> ListAsync(Guid companyId, string? channel, Guid? productId, string? search, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<int> CountAsync(Guid companyId, string? channel, Guid? productId, string? search, CancellationToken cancellationToken = default);
}

internal static class ChannelListingMapping
{
    public static ChannelListingDto ToDto(this ChannelListing l) => new(
        l.Id, l.Channel, l.ChannelSku, l.ProductId, l.ChannelProductId, l.Title, l.SellingPrice, l.Mrp, l.Status, l.CreatedAt, l.UpdatedAt);
}
