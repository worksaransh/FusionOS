using System.Reflection;
using FluentValidation;
using FusionOS.BuildingBlocks.Application.Behaviors;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FusionOS.BuildingBlocks.Application;

public static class DependencyInjection
{
    /// <summary>
    /// Registers MediatR + FluentValidation + the standard pipeline for a module's
    /// Application assembly. Pipeline order is deliberate: log everything first,
    /// reject invalid input before checking permissions, check plan entitlement
    /// immediately after RBAC permission (same "is this allowed at all" family of
    /// check, just plan-scoped instead of user-scoped — see PlanEntitlementBehavior's
    /// own doc comment), then tenant-scope, then audit only what succeeds.
    /// </summary>
    public static IServiceCollection AddModuleApplication(this IServiceCollection services, Assembly assembly)
    {
        services.AddMediatR(cfg => cfg.RegisterServicesFromAssembly(assembly));
        services.AddValidatorsFromAssembly(assembly);

        // Every module calls this, so the shared pipeline must be registered once only
        // (TryAddEnumerable skips an identical registration). Plain AddTransient here ran
        // each behavior once per module (16x): audit rows written 16 times per command.
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(LoggingBehavior<,>)));
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(ValidationBehavior<,>)));
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(AuthorizationBehavior<,>)));
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(PlanEntitlementBehavior<,>)));
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(TenantIsolationBehavior<,>)));
        services.TryAddEnumerable(ServiceDescriptor.Transient(typeof(MediatR.IPipelineBehavior<,>), typeof(AuditBehavior<,>)));

        return services;
    }
}
