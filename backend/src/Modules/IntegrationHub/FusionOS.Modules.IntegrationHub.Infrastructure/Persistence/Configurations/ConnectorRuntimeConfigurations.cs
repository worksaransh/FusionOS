using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Persistence.Configurations;

public sealed class ConnectorSettingConfiguration : IEntityTypeConfiguration<ConnectorSetting>
{
    public void Configure(EntityTypeBuilder<ConnectorSetting> builder)
    {
        builder.ToTable("connector_settings");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Name).HasMaxLength(60).IsRequired();
        builder.Property(x => x.CipherText).HasMaxLength(8000).IsRequired();
        builder.UseXminAsConcurrencyToken();
        builder.Ignore(x => x.RowVersion);
        builder.HasIndex(x => new { x.ConnectorConnectionId, x.Name }).IsUnique();
        builder.Ignore(x => x.DomainEvents);
    }
}

public sealed class ConnectorStreamStateConfiguration : IEntityTypeConfiguration<ConnectorStreamState>
{
    public void Configure(EntityTypeBuilder<ConnectorStreamState> builder)
    {
        builder.ToTable("connector_stream_states");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Stream).HasMaxLength(60).IsRequired();
        builder.Property(x => x.Cursor).HasMaxLength(2000);
        builder.Property(x => x.LastStatus).HasConversion<string>().HasMaxLength(20).IsRequired();
        builder.Property(x => x.LastError).HasMaxLength(1000);
        builder.UseXminAsConcurrencyToken();
        builder.Ignore(x => x.RowVersion);
        builder.HasIndex(x => new { x.ConnectorConnectionId, x.Stream }).IsUnique();
        builder.HasIndex(x => new { x.Enabled, x.NextRunAt });
        builder.Ignore(x => x.DomainEvents);
    }
}

public sealed class ConnectorSyncItemConfiguration : IEntityTypeConfiguration<ConnectorSyncItem>
{
    public void Configure(EntityTypeBuilder<ConnectorSyncItem> builder)
    {
        builder.ToTable("connector_sync_items");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Stream).HasMaxLength(100).IsRequired();
        builder.Property(x => x.ExternalId).HasMaxLength(200).IsRequired();
        builder.Property(x => x.ContentHash).HasMaxLength(64).IsRequired();
        builder.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsRequired();
        builder.Property(x => x.Error).HasMaxLength(1000);
        builder.Property(x => x.Payload).HasMaxLength(ConnectorSyncItem.MaxPayloadLength);
        builder.Property(x => x.Summary).HasMaxLength(300);
        builder.UseXminAsConcurrencyToken();
        builder.Ignore(x => x.RowVersion);
        builder.HasIndex(x => new { x.ConnectorConnectionId, x.Stream, x.ExternalId, x.ContentHash }).IsUnique();
        builder.HasIndex(x => new { x.ConnectorConnectionId, x.Status, x.LastAttemptAt });
        builder.Ignore(x => x.DomainEvents);
    }
}
