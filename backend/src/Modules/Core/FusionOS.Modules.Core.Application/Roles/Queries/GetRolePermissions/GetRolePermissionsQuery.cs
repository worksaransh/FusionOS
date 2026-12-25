using FusionOS.BuildingBlocks.Application.Abstractions;

namespace FusionOS.Modules.Core.Application.Roles.Queries.GetRolePermissions;

/// <summary>Read-gated (2026-07-14 sprint audit, Phase H2) — requires "core.role.manage".</summary>
public sealed record GetRolePermissionsQuery(Guid CompanyId, Guid RoleId) : IQuery<IReadOnlyList<string>>, IRequireAnyPermission
{
    // Viewing only: role administrators, and auditors reviewing who can do what.
    public string[] RequiredPermissions => Array.Empty<string>();
    public string[] AnyOfPermissions => new[] { "core.role.manage", "core.audit.read" };
}
