namespace FusionOS.BuildingBlocks.Application.Abstractions;

/// <summary>
/// Implemented by commands/queries that must be authorized before the handler runs.
/// Enforced by AuthorizationBehavior — every module opts in explicitly per
/// 07_SECURITY.md §2 rather than relying on a default-allow posture.
/// </summary>
public interface IRequirePermission
{
    string[] RequiredPermissions { get; }
}

/// <summary>
/// For read-only requests that more than one kind of user may make (e.g. role
/// administrators and auditors both viewing roles): the caller needs at least ONE
/// of <see cref="AnyOfPermissions"/>, on top of every code in RequiredPermissions.
/// </summary>
public interface IRequireAnyPermission : IRequirePermission
{
    string[] AnyOfPermissions { get; }
}
