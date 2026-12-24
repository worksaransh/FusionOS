using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.Inventory.Domain.Channels;
using FusionOS.Modules.Inventory.Domain.Reservations;
using FusionOS.Modules.Inventory.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FusionOS.Modules.Inventory.Infrastructure.Channels;

/// <summary>
/// Inventory's side of the channel-commerce contract: resolves channel SKUs through
/// the channel SKU mapping and reports sellable stock per mapped listing
/// (ledger on hand across all warehouses minus active reservations, floored at 0).
/// </summary>
public sealed class ChannelCatalogService(InventoryDbContext db) : IChannelCatalogService
{
    public async Task<IReadOnlyDictionary<string, ChannelSkuMatch>> ResolveSkusAsync(Guid companyId, string channel, IReadOnlyCollection<string> channelSkus, CancellationToken cancellationToken = default)
    {
        var wanted = channelSkus.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim().ToUpperInvariant()).Distinct().ToList();
        var result = new Dictionary<string, ChannelSkuMatch>(StringComparer.OrdinalIgnoreCase);
        if (wanted.Count == 0) return result;

        var ch = channel.Trim().ToUpper();
        var rows = await db.ChannelListings.AsNoTracking()
            .Where(l => l.CompanyId == companyId && l.Channel.ToUpper() == ch && l.Status != ChannelListing.StatusInactive
                        && wanted.Contains(l.ChannelSku.ToUpper()))
            .Select(l => new { l.ChannelSku, l.ProductId, l.ChannelProductId })
            .ToListAsync(cancellationToken);
        foreach (var r in rows) result[r.ChannelSku] = new ChannelSkuMatch(r.ChannelSku, r.ProductId, r.ChannelProductId);
        return result;
    }

    public async Task<IReadOnlyList<ChannelStockLevel>> GetStockLevelsAsync(Guid companyId, string channel, CancellationToken cancellationToken = default)
    {
        var ch = channel.Trim().ToUpper();
        var listings = await db.ChannelListings.AsNoTracking()
            .Where(l => l.CompanyId == companyId && l.Channel.ToUpper() == ch && l.Status != ChannelListing.StatusInactive)
            .Select(l => new { l.ChannelSku, l.ChannelProductId, l.ProductId })
            .ToListAsync(cancellationToken);
        if (listings.Count == 0) return [];

        var productIds = listings.Select(l => l.ProductId).Distinct().ToList();
        var onHand = await db.LedgerEntries.AsNoTracking()
            .Where(e => e.CompanyId == companyId && productIds.Contains(e.ProductId))
            .GroupBy(e => e.ProductId)
            .Select(g => new { ProductId = g.Key, Qty = g.Sum(e => e.QuantityDelta) })
            .ToDictionaryAsync(x => x.ProductId, x => x.Qty, cancellationToken);
        var reserved = await db.Reservations.AsNoTracking()
            .Where(r => r.CompanyId == companyId && r.Status == ReservationStatus.Active && productIds.Contains(r.ProductId))
            .GroupBy(r => r.ProductId)
            .Select(g => new { ProductId = g.Key, Qty = g.Sum(r => r.Quantity) })
            .ToDictionaryAsync(x => x.ProductId, x => x.Qty, cancellationToken);

        return listings.Select(l =>
        {
            var available = onHand.GetValueOrDefault(l.ProductId) - reserved.GetValueOrDefault(l.ProductId);
            return new ChannelStockLevel(l.ChannelSku, l.ChannelProductId, l.ProductId, Math.Max(0, Math.Floor(available)));
        }).ToList();
    }
}
