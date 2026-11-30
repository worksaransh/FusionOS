using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FusionOS.Modules.Sales.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddChannelOrders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "channel_orders",
                schema: "sales",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Channel = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    ChannelOrderId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    SalesOrderId = table.Column<Guid>(type: "uuid", nullable: false),
                    ChannelOrderDate = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    BuyerName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    ShipToState = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    ChannelStatus = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    OrderTotal = table.Column<decimal>(type: "numeric(18,4)", precision: 18, scale: 4, nullable: false),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    UpdatedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    CompanyId = table.Column<Guid>(type: "uuid", nullable: false),
                    BranchId = table.Column<Guid>(type: "uuid", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false),
                    DeletedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    DeletedBy = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_channel_orders", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_channel_orders_CompanyId_Channel_ChannelOrderId",
                schema: "sales",
                table: "channel_orders",
                columns: new[] { "CompanyId", "Channel", "ChannelOrderId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_channel_orders_CompanyId_SalesOrderId",
                schema: "sales",
                table: "channel_orders",
                columns: new[] { "CompanyId", "SalesOrderId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "channel_orders",
                schema: "sales");
        }
    }
}
