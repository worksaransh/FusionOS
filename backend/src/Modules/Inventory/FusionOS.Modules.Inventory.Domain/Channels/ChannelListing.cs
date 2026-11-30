using FusionOS.SharedKernel;

namespace FusionOS.Modules.Inventory.Domain.Channels;

/// <summary>
/// Maps a sales-channel SKU (Shopify, Amazon, Flipkart, Meesho, Myntra …) to a
/// FusionOS product — the "channel SKU ↔ master SKU" mapping order and
/// inventory sync rely on, in the same way Unicommerce keeps a channel
/// catalogue per marketplace. One row per (company, channel, channel SKU);
/// several channel SKUs may point at the same product (bundles/pack sizes are
/// out of scope: quantity is always 1:1).
///
/// Status follows the listing lifecycle: Mapped (linked, not yet live),
/// Listed (live on the channel) and Inactive (soft-removed; never deleted).
/// </summary>
public sealed class ChannelListing : TenantAggregateRoot
{
    public const string StatusMapped = "Mapped";
    public const string StatusListed = "Listed";
    public const string StatusInactive = "Inactive";

    public string Channel { get; private set; } = default!;
    public string ChannelSku { get; private set; } = default!;
    public Guid ProductId { get; private set; }
    /// <summary>Channel's own item id: Shopify product/variant id, Amazon ASIN, Flipkart FSN/listing id, Meesho catalogue id.</summary>
    public string? ChannelProductId { get; private set; }
    public string? Title { get; private set; }
    public decimal? SellingPrice { get; private set; }
    public decimal? Mrp { get; private set; }
    public string Status { get; private set; } = StatusMapped;

    private ChannelListing() { }

    public static ChannelListing Create(Guid companyId, string channel, string channelSku, Guid productId,
        string? channelProductId, string? title, decimal? sellingPrice, decimal? mrp, string? status)
    {
        if (string.IsNullOrWhiteSpace(channel)) throw new ArgumentException("Channel is required.", nameof(channel));
        if (string.IsNullOrWhiteSpace(channelSku)) throw new ArgumentException("Channel SKU is required.", nameof(channelSku));
        if (productId == Guid.Empty) throw new ArgumentException("Product is required.", nameof(productId));

        var listing = new ChannelListing
        {
            CompanyId = companyId,
            Channel = channel.Trim(),
            ChannelSku = channelSku.Trim(),
        };
        listing.Update(productId, channelProductId, title, sellingPrice, mrp, status);
        return listing;
    }

    public void Update(Guid productId, string? channelProductId, string? title, decimal? sellingPrice, decimal? mrp, string? status)
    {
        if (productId == Guid.Empty) throw new ArgumentException("Product is required.", nameof(productId));
        if (sellingPrice < 0) throw new ArgumentException("Selling price cannot be negative.", nameof(sellingPrice));
        if (mrp < 0) throw new ArgumentException("MRP cannot be negative.", nameof(mrp));

        ProductId = productId;
        ChannelProductId = string.IsNullOrWhiteSpace(channelProductId) ? null : channelProductId.Trim();
        Title = string.IsNullOrWhiteSpace(title) ? null : title.Trim();
        SellingPrice = sellingPrice;
        Mrp = mrp;
        Status = NormalizeStatus(status);
    }

    public void Deactivate() => Status = StatusInactive;

    public static string NormalizeStatus(string? status) => status?.Trim().ToLowerInvariant() switch
    {
        "listed" or "live" or "active" => StatusListed,
        "inactive" => StatusInactive,
        _ => StatusMapped,
    };
}
