using FusionOS.Modules.Inventory.Application.Channels.Commands.DeactivateChannelListing;
using FusionOS.Modules.Inventory.Application.Channels.Commands.UpsertChannelListings;
using FusionOS.Modules.Inventory.Application.Channels.Contracts;
using FusionOS.Modules.Inventory.Application.Channels.Queries.ListChannelListings;
using MediatR;
using Microsoft.AspNetCore.Mvc;

namespace FusionOS.Modules.Inventory.Api.Controllers;

/// <summary>
/// Sales-channel SKU mapping (Shopify / Amazon / Flipkart / Meesho / …):
/// which channel SKU is which FusionOS product. POST is an upsert keyed by
/// (channel, channel SKU) so the same call serves single edits and bulk
/// mapping imports.
/// </summary>
[ApiController]
[Route("api/v1/inventory/channel-listings")]
public sealed class ChannelListingsController : ControllerBase
{
    private readonly ISender _sender;

    public ChannelListingsController(ISender sender) => _sender = sender;

    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> List([FromQuery] Guid companyId, [FromQuery] string? channel = null, [FromQuery] Guid? productId = null,
        [FromQuery] string? search = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 25, CancellationToken cancellationToken = default)
    {
        var result = await _sender.Send(new ListChannelListingsQuery(companyId, channel, productId, search, page, pageSize), cancellationToken);
        return Ok(result);
    }

    [HttpPost]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Upsert([FromBody] UpsertChannelListingsRequest request, CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new UpsertChannelListingsCommand(request.CompanyId, request.Listings), cancellationToken);
        return Ok(result);
    }

    // Soft-deactivate only — never a DELETE (04_DATABASE_GUIDELINES.md).
    [HttpPost("{id:guid}/deactivate")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Deactivate(Guid id, [FromBody] DeactivateChannelListingRequest request, CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new DeactivateChannelListingCommand(request.CompanyId, id), cancellationToken);
        return Ok(result);
    }
}

public sealed record UpsertChannelListingsRequest(Guid CompanyId, IReadOnlyList<ChannelListingInput> Listings);

public sealed record DeactivateChannelListingRequest(Guid CompanyId);
