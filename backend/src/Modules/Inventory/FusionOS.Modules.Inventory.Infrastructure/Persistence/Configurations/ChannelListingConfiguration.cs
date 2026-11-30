using FusionOS.Modules.Inventory.Domain.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FusionOS.Modules.Inventory.Infrastructure.Persistence.Configurations;

public sealed class ChannelListingConfiguration : IEntityTypeConfiguration<ChannelListing>
{
    public void Configure(EntityTypeBuilder<ChannelListing> builder)
    {
        builder.ToTable("channel_listings");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Channel).HasMaxLength(50).IsRequired();
        builder.Property(x => x.ChannelSku).HasMaxLength(100).IsRequired();
        builder.Property(x => x.ChannelProductId).HasMaxLength(100);
        builder.Property(x => x.Title).HasMaxLength(300);
        builder.Property(x => x.SellingPrice).HasPrecision(18, 4);
        builder.Property(x => x.Mrp).HasPrecision(18, 4);
        builder.Property(x => x.Status).HasMaxLength(20).IsRequired();
        builder.UseXminAsConcurrencyToken();
        builder.Ignore(x => x.RowVersion);
        builder.HasIndex(x => new { x.CompanyId, x.Channel, x.ChannelSku }).IsUnique();
        builder.HasIndex(x => new { x.CompanyId, x.ProductId });
        builder.Ignore(x => x.DomainEvents);
    }
}
