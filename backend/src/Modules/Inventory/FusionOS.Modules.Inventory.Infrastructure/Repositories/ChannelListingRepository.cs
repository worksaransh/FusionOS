using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using FusionOS.Modules.Inventory.Domain.Channels;
using FusionOS.Modules.Inventory.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FusionOS.Modules.Inventory.Infrastructure.Repositories;

public sealed class ChannelListingRepository : IChannelListingRepository
{
    private readonly InventoryDbContext _context;

    public ChannelListingRepository(InventoryDbContext context) => _context = context;

    public async Task<IReadOnlyList<ChannelListing>> GetByKeysAsync(Guid companyId, IReadOnlyCollection<(string Channel, string ChannelSku)> keys, CancellationToken cancellationToken = default)
    {
        if (keys.Count == 0) return Array.Empty<ChannelListing>();
        var channels = keys.Select(k => k.Channel.ToUpper()).Distinct().ToList();
        var skus = keys.Select(k => k.ChannelSku.ToUpper()).Distinct().ToList();
        var candidates = await _context.ChannelListings
            .Where(l => l.CompanyId == companyId && channels.Contains(l.Channel.ToUpper()) && skus.Contains(l.ChannelSku.ToUpper()))
            .ToListAsync(cancellationToken);
        var wanted = keys.Select(k => (k.Channel.ToUpperInvariant(), k.ChannelSku.ToUpperInvariant())).ToHashSet();
        return candidates.Where(l => wanted.Contains((l.Channel.ToUpperInvariant(), l.ChannelSku.ToUpperInvariant()))).ToList();
    }

    public Task<ChannelListing?> GetByIdAsync(Guid companyId, Guid id, CancellationToken cancellationToken = default) =>
        _context.ChannelListings.FirstOrDefaultAsync(l => l.CompanyId == companyId && l.Id == id, cancellationToken);

    public async Task AddAsync(ChannelListing listing, CancellationToken cancellationToken = default) =>
        await _context.ChannelListings.AddAsync(listing, cancellationToken);

    public async Task<IReadOnlyList<ChannelListing>> ListAsync(Guid companyId, string? channel, Guid? productId, string? search, int page, int pageSize, CancellationToken cancellationToken = default) =>
        await Filtered(companyId, channel, productId, search)
            .OrderBy(l => l.Channel).ThenBy(l => l.ChannelSku)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

    public Task<int> CountAsync(Guid companyId, string? channel, Guid? productId, string? search, CancellationToken cancellationToken = default) =>
        Filtered(companyId, channel, productId, search).CountAsync(cancellationToken);

    private IQueryable<ChannelListing> Filtered(Guid companyId, string? channel, Guid? productId, string? search)
    {
        var query = _context.ChannelListings.Where(l => l.CompanyId == companyId);
        if (!string.IsNullOrWhiteSpace(channel)) query = query.Where(l => l.Channel == channel.Trim());
        if (productId.HasValue) query = query.Where(l => l.ProductId == productId.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern = $"%{search.Trim()}%";
            query = query.Where(l => EF.Functions.ILike(l.ChannelSku, pattern) || (l.Title != null && EF.Functions.ILike(l.Title, pattern)) || (l.ChannelProductId != null && EF.Functions.ILike(l.ChannelProductId, pattern)));
        }
        return query;
    }
}
