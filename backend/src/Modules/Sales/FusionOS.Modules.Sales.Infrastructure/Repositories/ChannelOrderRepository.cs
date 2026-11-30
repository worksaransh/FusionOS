using FusionOS.Modules.Sales.Application.ChannelOrders;
using FusionOS.Modules.Sales.Domain.ChannelOrders;
using FusionOS.Modules.Sales.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FusionOS.Modules.Sales.Infrastructure.Repositories;

public sealed class ChannelOrderRepository : IChannelOrderRepository
{
    private readonly SalesDbContext _context;

    public ChannelOrderRepository(SalesDbContext context) => _context = context;

    public async Task<IReadOnlyList<ChannelOrder>> GetByChannelOrderIdsAsync(Guid companyId, string channel, IReadOnlyCollection<string> channelOrderIds, CancellationToken cancellationToken = default)
    {
        var upper = channelOrderIds.Select(i => i.ToUpper()).Distinct().ToList();
        return await _context.ChannelOrders
            .Where(o => o.CompanyId == companyId && o.Channel == channel && upper.Contains(o.ChannelOrderId.ToUpper()))
            .ToListAsync(cancellationToken);
    }

    public async Task AddAsync(ChannelOrder order, CancellationToken cancellationToken = default) =>
        await _context.ChannelOrders.AddAsync(order, cancellationToken);

    public async Task<Guid?> FindCustomerIdByCodeAsync(Guid companyId, string code, CancellationToken cancellationToken = default)
    {
        var normalized = code.Trim().ToUpper();
        var id = await _context.Customers
            .Where(c => c.CompanyId == companyId && c.Code == normalized)
            .Select(c => c.Id)
            .FirstOrDefaultAsync(cancellationToken);
        return id == Guid.Empty ? null : id;
    }

    public async Task<IReadOnlyList<ChannelOrder>> ListAsync(Guid companyId, string? channel, string? search, int page, int pageSize, CancellationToken cancellationToken = default) =>
        await Filtered(companyId, channel, search)
            .OrderByDescending(o => o.ChannelOrderDate ?? o.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

    public Task<int> CountAsync(Guid companyId, string? channel, string? search, CancellationToken cancellationToken = default) =>
        Filtered(companyId, channel, search).CountAsync(cancellationToken);

    private IQueryable<ChannelOrder> Filtered(Guid companyId, string? channel, string? search)
    {
        var q = _context.ChannelOrders.Where(o => o.CompanyId == companyId);
        if (!string.IsNullOrWhiteSpace(channel)) q = q.Where(o => o.Channel == channel.Trim());
        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern = $"%{search.Trim()}%";
            q = q.Where(o => EF.Functions.ILike(o.ChannelOrderId, pattern) || (o.BuyerName != null && EF.Functions.ILike(o.BuyerName, pattern)));
        }
        return q;
    }
}
