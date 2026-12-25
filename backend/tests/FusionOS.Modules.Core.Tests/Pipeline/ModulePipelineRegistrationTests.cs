using FluentAssertions;
using FusionOS.BuildingBlocks.Application;
using FusionOS.BuildingBlocks.Application.Behaviors;
using MediatR;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FusionOS.Modules.Core.Tests.Pipeline;

public class ModulePipelineRegistrationTests
{
    [Fact]
    public void AddModuleApplication_CalledByManyModules_RegistersEachPipelineBehaviorOnce()
    {
        var services = new ServiceCollection();

        // Every module calls AddModuleApplication with its own assembly.
        services.AddModuleApplication(typeof(ModulePipelineRegistrationTests).Assembly);
        services.AddModuleApplication(typeof(FusionOS.Modules.Core.Application.Auth.Commands.Login.LoginCommandHandler).Assembly);
        services.AddModuleApplication(typeof(AuditBehavior<,>).Assembly);

        var behaviors = services.Where(d => d.ServiceType == typeof(IPipelineBehavior<,>)).Select(d => d.ImplementationType).ToList();

        behaviors.Should().OnlyHaveUniqueItems();
        behaviors.Should().ContainSingle(t => t == typeof(AuditBehavior<,>));
        behaviors.Should().ContainSingle(t => t == typeof(AuthorizationBehavior<,>));
    }
}
