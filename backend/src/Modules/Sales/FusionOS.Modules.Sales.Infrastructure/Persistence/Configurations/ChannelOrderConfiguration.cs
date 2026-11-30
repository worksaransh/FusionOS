using FusionOS.Modules.Sales.Domain.ChannelOrders;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FusionOS.Modules.Sales.Infrastructure.Persistence.Configurations;

public sealed class ChannelOrderConfiguration : IEntityTypeConfiguration<ChannelOrder>
{
    public void Configure(EntityTypeBuilder<ChannelOrder> builder)
    {
        builder.ToTable("channel_orders");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Channel).HasMaxLength(50).IsRequired();
        builder.Property(x => x.ChannelOrderId).HasMaxLength(100).IsRequired();
        builder.Property(x => x.BuyerName).HasMaxLength(200);
        builder.Property(x => x.ShipToState).HasMaxLength(100);
        builder.Property(x => x.ChannelStatus).HasMaxLength(50);
        builder.Property(x => x.OrderTotal).HasPrecision(18, 4);
        builder.UseXminAsConcurrencyToken();
        builder.Ignore(x => x.RowVersion);
        builder.HasIndex(x => new { x.CompanyId, x.Channel, x.ChannelOrderId }).IsUnique();
        builder.HasIndex(x => new { x.CompanyId, x.SalesOrderId });
        builder.Ignore(x => x.DomainEvents);
    }
}
