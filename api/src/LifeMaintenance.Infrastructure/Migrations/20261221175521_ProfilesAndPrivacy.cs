using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class ProfilesAndPrivacy : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "vehicles",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "upi_transactions",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "subscriptions",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "savings_goals",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "failed_pin_attempts",
                table: "profiles",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "pin_hash",
                table: "profiles",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "pin_locked_until",
                table: "profiles",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "role",
                table: "profiles",
                type: "text",
                nullable: false,
                defaultValue: "member");

            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "custom_reminders",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "is_private",
                table: "bills",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        
            // Profiles from before roles existed: each login's household owner becomes its admin;
            // a login without a household gets its first profile (by name) as admin.
            migrationBuilder.Sql("""
                UPDATE profiles p SET role = 'admin'
                FROM households h, jsonb_array_elements(h.members) m
                WHERE h.account_id = p.account_id AND m->>'role' = 'owner' AND m->>'userId' = p.id;

                UPDATE profiles p SET role = 'admin'
                WHERE p.id = (SELECT q.id FROM profiles q WHERE q.account_id = p.account_id ORDER BY q.name, q.id LIMIT 1)
                  AND NOT EXISTS (SELECT 1 FROM profiles a WHERE a.account_id = p.account_id AND a.role = 'admin');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "is_private",
                table: "vehicles");

            migrationBuilder.DropColumn(
                name: "is_private",
                table: "upi_transactions");

            migrationBuilder.DropColumn(
                name: "is_private",
                table: "subscriptions");

            migrationBuilder.DropColumn(
                name: "is_private",
                table: "savings_goals");

            migrationBuilder.DropColumn(
                name: "failed_pin_attempts",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "pin_hash",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "pin_locked_until",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "role",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "is_private",
                table: "custom_reminders");

            migrationBuilder.DropColumn(
                name: "is_private",
                table: "bills");
        }
    }
}
