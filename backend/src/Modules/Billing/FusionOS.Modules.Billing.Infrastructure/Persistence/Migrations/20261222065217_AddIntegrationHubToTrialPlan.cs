using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FusionOS.Modules.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddIntegrationHubToTrialPlan : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The default TRIAL plan is meant to include every module, but integration_hub
            // was missing from the seed, so trial companies got 403 on Integration Hub.
            migrationBuilder.Sql(@"UPDATE billing.plans SET ""IncludedModules"" = ""IncludedModules"" || ',integration_hub'
WHERE ""Code"" = 'TRIAL' AND (',' || ""IncludedModules"" || ',') NOT LIKE '%,integration_hub,%';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"UPDATE billing.plans SET ""IncludedModules"" = replace(""IncludedModules"", ',integration_hub', '') WHERE ""Code"" = 'TRIAL';");
        }
    }
}
