using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class ProfileCredentials : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "profile_credentials",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    profile_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    credential_id = table.Column<byte[]>(type: "bytea", nullable: false),
                    public_key = table.Column<byte[]>(type: "bytea", nullable: false),
                    sign_count = table.Column<long>(type: "bigint", nullable: false),
                    device_name = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_used_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_profile_credentials", x => x.id);
                    table.ForeignKey(
                        name: "fk_profile_credentials_profiles_account_id_profile_id",
                        columns: x => new { x.account_id, x.profile_id },
                        principalTable: "profiles",
                        principalColumns: new[] { "account_id", "id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_profile_credentials_account_id_profile_id",
                table: "profile_credentials",
                columns: new[] { "account_id", "profile_id" });

            migrationBuilder.CreateIndex(
                name: "ix_profile_credentials_credential_id",
                table: "profile_credentials",
                column: "credential_id",
                unique: true);

            // Like every other table: nothing reachable through Supabase's public Data API (the API's own
            // database role bypasses this).
            migrationBuilder.Sql("ALTER TABLE profile_credentials ENABLE ROW LEVEL SECURITY;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "profile_credentials");
        }
    }
}
