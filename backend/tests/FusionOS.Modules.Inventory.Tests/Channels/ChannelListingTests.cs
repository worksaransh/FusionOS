using FluentAssertions;
using FusionOS.BuildingBlocks.Application.Exceptions;
using FusionOS.Modules.Inventory.Application.Channels.Commands.UpsertChannelListings;
using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using FusionOS.Modules.Inventory.Application.Products.Contracts;
using FusionOS.Modules.Inventory.Domain.Channels;
using FusionOS.Modules.Inventory.Domain.Products;
using NSubstitute;
using Xunit;

namespace FusionOS.Modules.Inventory.Tests.Channels;

public class ChannelListingTests
{
    [Fact]
    public void Create_TrimsAndDefaultsToMapped()
    {
        var listing = ChannelListing.Create(Guid.NewGuid(), " Amazon ", " AMZ-1 ", Guid.NewGuid(), " B0ASIN ", null, 99m, 120m, null);

        listing.Channel.Should().Be("Amazon");
        listing.ChannelSku.Should().Be("AMZ-1");
        listing.ChannelProductId.Should().Be("B0ASIN");
        listing.Status.Should().Be(ChannelListing.StatusMapped);
    }

    [Theory]
    [InlineData("live", "Listed")]
    [InlineData("LISTED", "Listed")]
    [InlineData("inactive", "Inactive")]
    [InlineData("whatever", "Mapped")]
    public void NormalizeStatus_MapsKnownValues(string input, string expected) =>
        ChannelListing.NormalizeStatus(input).Should().Be(expected);

    [Fact]
    public void Create_WithoutProduct_Throws()
    {
        var act = () => ChannelListing.Create(Guid.NewGuid(), "Shopify", "SKU", Guid.Empty, null, null, null, null, null);
        act.Should().Throw<ArgumentException>();
    }

    [Fact]
    public void Update_WithNegativePrice_Throws()
    {
        var listing = ChannelListing.Create(Guid.NewGuid(), "Shopify", "SKU", Guid.NewGuid(), null, null, null, null, null);
        var act = () => listing.Update(listing.ProductId, null, null, -1m, null, null);
        act.Should().Throw<ArgumentException>();
    }

    [Fact]
    public void Deactivate_MarksInactive()
    {
        var listing = ChannelListing.Create(Guid.NewGuid(), "Shopify", "SKU", Guid.NewGuid(), null, null, null, null, "Listed");
        listing.Deactivate();
        listing.Status.Should().Be(ChannelListing.StatusInactive);
    }
}

public class UpsertChannelListingsCommandHandlerTests
{
    [Fact]
    public async Task Handle_CreatesNewAndUpdatesExisting_KeepingFieldsNotSent()
    {
        var companyId = Guid.NewGuid();
        var product = Product.Create(companyId, "SKU-1", "Pen", "PCS");
        var existing = ChannelListing.Create(companyId, "Amazon", "AMZ-1", product.Id, "B0ASIN", "Pen", 10m, 12m, "Listed");

        var listings = Substitute.For<IChannelListingRepository>();
        listings.GetByKeysAsync(companyId, Arg.Any<IReadOnlyCollection<(string, string)>>(), Arg.Any<CancellationToken>())
            .Returns(new[] { existing });
        var products = Substitute.For<IProductRepository>();
        products.GetByIdAsync(product.Id, Arg.Any<CancellationToken>()).Returns(product);
        var unitOfWork = Substitute.For<IUnitOfWork>();

        var handler = new UpsertChannelListingsCommandHandler(listings, products, unitOfWork);
        var result = await handler.Handle(new UpsertChannelListingsCommand(companyId, new[]
        {
            new ChannelListingInput("amazon", "amz-1", product.Id, SellingPrice: 15m),
            new ChannelListingInput("Shopify", "SKU-1", product.Id),
        }), CancellationToken.None);

        result.Created.Should().Be(1);
        result.Updated.Should().Be(1);
        existing.SellingPrice.Should().Be(15m);
        existing.ChannelProductId.Should().Be("B0ASIN");
        existing.Mrp.Should().Be(12m);
        existing.Status.Should().Be("Listed");
        await listings.Received(1).AddAsync(Arg.Is<ChannelListing>(l => l.Channel == "Shopify"), Arg.Any<CancellationToken>());
        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_WithProductFromAnotherCompany_Throws()
    {
        var product = Product.Create(Guid.NewGuid(), "SKU-1", "Pen", "PCS");
        var products = Substitute.For<IProductRepository>();
        products.GetByIdAsync(product.Id, Arg.Any<CancellationToken>()).Returns(product);
        var handler = new UpsertChannelListingsCommandHandler(Substitute.For<IChannelListingRepository>(), products, Substitute.For<IUnitOfWork>());

        var act = () => handler.Handle(new UpsertChannelListingsCommand(Guid.NewGuid(), new[] { new ChannelListingInput("Amazon", "X", product.Id) }), CancellationToken.None);

        await act.Should().ThrowAsync<ValidationException>();
    }
}
