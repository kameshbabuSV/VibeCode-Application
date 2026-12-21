# Life Maintenance API

ASP.NET Core (.NET 9) Web API · EF Core + Npgsql · Supabase Postgres + Supabase Auth.

```
src/LifeMaintenance.Api             endpoints, Supabase token validation, per-login scoping
src/LifeMaintenance.Core            entities, recurrence rules (port of web/src/lib/recurrence.ts)
src/LifeMaintenance.Infrastructure  AppDbContext, migrations
tests/LifeMaintenance.Tests         unit tests
```

## How sign-in works

The web app signs users up and in with **Supabase Auth**: email codes, passwords and resets all happen there.
It sends the Supabase access token to this API as `Authorization: Bearer …`. The API checks the token against
the project's published signing keys, then finds (or on first call creates) the account for that user. Every
table row carries `account_id`, and a global query filter hides other accounts' rows. `X-Profile-Id` picks which
profile on the login is acting (the owner by default).

## Supabase dashboard settings

1. **Authentication → Sign In / Providers → Email**: Email enabled, *Confirm email* on, minimum password length **12**.
2. **Authentication → Emails → Templates**: the app asks for a **code**, not a link. Put `{{ .Token }}` in these templates:
   - *Confirm signup* and *Magic Link* (both are used for the sign-up code), e.g. `Your Life Maintenance code is {{ .Token }}`
   - *Reset Password*, e.g. `Your password reset code is {{ .Token }}`
3. **Built-in email limits**: Supabase's built-in mailer only delivers to your project team's addresses, a few per hour.
   That's enough for testing. For real users, add custom SMTP (e.g. Resend) under **Authentication → Emails → SMTP**.
4. **Data API** off. This API is the only way in.

## Run locally

```bash
cd api/src/LifeMaintenance.Api
# Session pooler values from Supabase → Connect. Key=value format (Npgsql doesn't read postgresql:// URIs):
dotnet user-secrets set "ConnectionStrings:Default" "Host=aws-0-ap-south-1.pooler.supabase.com;Port=5432;Database=postgres;Username=postgres.<project-ref>;Password=<db-password>;SSL Mode=Require"
dotnet user-secrets set "Supabase:Url" "https://<project-ref>.supabase.co"
dotnet run
```

In Development the API applies migrations on start-up. Then open:
- http://localhost:5207/api/health → `{"status":"ok","database":true}`
- http://localhost:5207/scalar/v1 → API docs

Web app: copy `web/.env.example` to `web/.env.local` and fill in the URL and publishable key.

## Endpoints (so far)

| Area | Routes |
|---|---|
| Account | `GET /api/me`, `POST /api/account/setup`, `POST/PUT/DELETE /api/profiles`, `PUT /api/household`, `PUT /api/settings` |
| Bills | `GET/POST /api/bills`, `GET/PUT/DELETE /api/bills/{id}`, `PATCH /api/bills/{id}/ownership`, `PATCH /api/occurrences/{id}` |
| Payments | `GET/POST /api/payments` (append-only) |
| Subscriptions | `GET/POST /api/subscriptions`, `PUT/DELETE /api/subscriptions/{id}`, `PATCH …/ownership`, `POST …/renew` |

Vehicles, savings and reminders tables already exist in the schema. Their endpoints come next.

## Migrations

```bash
cd api
dotnet ef migrations add <Name> -p src/LifeMaintenance.Infrastructure -s src/LifeMaintenance.Infrastructure -o Migrations
```
