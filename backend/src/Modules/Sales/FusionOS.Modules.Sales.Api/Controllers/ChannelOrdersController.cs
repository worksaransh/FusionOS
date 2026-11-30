using FusionOS.Modules.Sales.Application.ChannelOrders;
using MediatR;
using Microsoft.AspNetCore.Mvc;

namespace FusionOS.Modules.Sales.Api.Controllers;

/// <summary>
/// Marketplace order import (Shopify / Amazon / Flipkart / Meesho / Unicommerce
/// order reports → FusionOS sales orders). Import is idempotent per channel
/// order id.
/// </summary>
[ApiController]
[Route("api/v1/sales/channel-orders")]
public sealed class ChannelOrdersController : ControllerBase
{
    private readonly ISender _sender;

    public ChannelOrdersController(ISender sender) => _sender = sender;

    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> List([FromQuery] Guid companyId, [FromQuery] string? channel = null, [FromQuery] string? search = null,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 25, CancellationToken cancellationToken = default) =>
        Ok(await _sender.Send(new ListChannelOrdersQuery(companyId, channel, search, page, pageSize), cancellationToken));

    [HttpPost("import")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Import([FromBody] ImportChannelOrdersRequest request, CancellationToken cancellationToken) =>
        Ok(await _sender.Send(new ImportChannelOrdersCommand(request.CompanyId, request.Channel, request.Orders, request.Confirm), cancellationToken));
}

public sealed record ImportChannelOrdersRequest(Guid CompanyId, string Channel, IReadOnlyList<ChannelOrderInput> Orders, bool Confirm = false);
