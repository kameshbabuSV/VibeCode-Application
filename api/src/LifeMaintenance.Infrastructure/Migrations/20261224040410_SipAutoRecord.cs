using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class SipAutoRecord : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "source",
                table: "savings_transactions",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "recorded_through",
                table: "savings_goals",
                type: "date",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "source",
                table: "savings_transactions");

            migrationBuilder.DropColumn(
                name: "recorded_through",
                table: "savings_goals");
        }
    }
}
