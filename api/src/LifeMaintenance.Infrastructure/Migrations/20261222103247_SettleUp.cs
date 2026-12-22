using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class SettleUp : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "upi_id",
                table: "profiles",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "on_behalf_of_user_id",
                table: "payments",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "owing_query",
                table: "payments",
                type: "jsonb",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "settle_entries",
                columns: table => new
                {
                    id = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    amount = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    date = table.Column<DateOnly>(type: "date", nullable: false),
                    paid_by_user_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    for_user_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    method = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    receipt = table.Column<string>(type: "jsonb", nullable: true),
                    created_by_user_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    query = table.Column<string>(type: "jsonb", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_settle_entries", x => new { x.account_id, x.id });
                    table.ForeignKey(
                        name: "fk_settle_entries_accounts_account_id",
                        column: x => x.account_id,
                        principalTable: "accounts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_settle_entries_account_id_date",
                table: "settle_entries",
                columns: new[] { "account_id", "date" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "settle_entries");

            migrationBuilder.DropColumn(
                name: "upi_id",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "on_behalf_of_user_id",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "owing_query",
                table: "payments");
        }
    }
}
