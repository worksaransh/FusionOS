using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace FusionOS.Modules.IntegrationHub.Api.Controllers;

/// <summary>Connector library: catalogue, connect, encrypted settings, test, streams, sync log.</summary>
[ApiController]
[Route("api/v1/integration-hub/library")]
public sealed class ConnectorLibraryController(ISender sender) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] Guid companyId, CancellationToken ct) =>
        Ok(await sender.Send(new GetConnectorLibraryQuery(companyId), ct));

    [HttpPost("connections")]
    public async Task<IActionResult> Install([FromBody] InstallConnectorRequest request, CancellationToken ct) =>
        Ok(await sender.Send(new InstallConnectorCommand(request.CompanyId, request.ConnectorCode, request.Label), ct));

    /// <summary>Write-only: secrets are never returned. Empty value = unchanged, "__clear__" = remove.</summary>
    [HttpPut("connections/{id:guid}/settings")]
    public async Task<IActionResult> SetSettings(Guid id, [FromBody] SetSettingsRequest request, CancellationToken ct) =>
        Ok(await sender.Send(new SetConnectionSettingsCommand(request.CompanyId, id, request.Values), ct));

    [HttpPost("connections/{id:guid}/test")]
    public async Task<IActionResult> Test(Guid id, [FromBody] CompanyRequest request, CancellationToken ct) =>
        Ok(await sender.Send(new TestConnectionCommand(request.CompanyId, id), ct));

    [HttpPut("connections/{id:guid}/streams/{stream}")]
    public async Task<IActionResult> ConfigureStream(Guid id, string stream, [FromBody] ConfigureStreamRequest request, CancellationToken ct) =>
        Ok(await sender.Send(new ConfigureStreamCommand(request.CompanyId, id, stream, request.Enabled, request.IntervalMinutes, request.ResetCursor), ct));

    [HttpPost("connections/{id:guid}/streams/{stream}/run")]
    public async Task<IActionResult> Run(Guid id, string stream, [FromBody] CompanyRequest request, CancellationToken ct) =>
        Ok(await sender.Send(new RunStreamCommand(request.CompanyId, id, stream), ct));

    [HttpGet("connections/{id:guid}/items")]
    public async Task<IActionResult> Items(Guid id, [FromQuery] Guid companyId, [FromQuery] string? status = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        Ok(await sender.Send(new ListSyncItemsQuery(companyId, id, status, page, pageSize), ct));

    [HttpPost("items/{itemId:guid}/retry")]
    public async Task<IActionResult> Retry(Guid itemId, [FromBody] CompanyRequest request, CancellationToken ct) =>
        Ok(new { status = await sender.Send(new RetrySyncItemCommand(request.CompanyId, itemId), ct) });
}

public sealed record InstallConnectorRequest(Guid CompanyId, string ConnectorCode, string Label);
public sealed record SetSettingsRequest(Guid CompanyId, Dictionary<string, string?> Values);
public sealed record ConfigureStreamRequest(Guid CompanyId, bool Enabled, int IntervalMinutes, bool ResetCursor = false);
public sealed record CompanyRequest(Guid CompanyId);

/// <summary>
/// Generic webhook gateway for library connectors:
/// POST /api/v1/integration-hub/webhooks/{connector}/{connectionId}. Anonymous
/// (providers can't send a JWT) — trust comes only from the connector's
/// signature verifier using the connection's encrypted webhook secret.
/// Unknown connection, unknown connector or bad signature all answer 401 with
/// no detail. The existing literal routes (razorpay/…, stripe/…) still win.
/// </summary>
[ApiController]
[Route("api/v1/integration-hub/webhooks")]
[AllowAnonymous]
public sealed class ConnectorWebhookGatewayController(
    IConnectorContextFactory contexts,
    IEnumerable<IWebhookVerifier> verifiers,
    IConnectorSyncEngine engine,
    ILogger<ConnectorWebhookGatewayController> logger) : ControllerBase
{
    private const int MaxBody = 1_000_000;

    [HttpPost("{connector}/{connectionId:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Receive(string connector, Guid connectionId, CancellationToken ct)
    {
        if (Request.ContentLength is > MaxBody) return StatusCode(StatusCodes.Status413PayloadTooLarge);
        var verifier = verifiers.FirstOrDefault(v => string.Equals(v.ConnectorCode, connector, StringComparison.OrdinalIgnoreCase));
        var context = verifier is null ? null : await contexts.CreateForWebhookAsync(connectionId, ct);
        if (verifier is null || context is null || !string.Equals(context.Manifest.Code, connector, StringComparison.OrdinalIgnoreCase))
            return Unauthorized();

        using var reader = new StreamReader(Request.Body);
        var body = await reader.ReadToEndAsync(ct);
        var headers = Request.Headers.ToDictionary(h => h.Key, h => h.Value.ToString(), StringComparer.OrdinalIgnoreCase);

        var topic = verifier.Verify(context, headers, body);
        if (topic is null)
        {
            logger.LogWarning("Webhook signature check failed for {Connector} connection {ConnectionId}", connector, connectionId);
            return Unauthorized();
        }

        var eventId = verifier.EventId(headers, body) ?? Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(body)))[..32];
        var status = await engine.IngestWebhookAsync(context, topic, eventId, body, ct);
        return Ok(new { received = true, status = status.ToString() });
    }
}
