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

## Endpoints

| Area | Routes |
|---|---|
| Data (all modules) | `GET /api/data` — everything on the login · `POST /api/sync` — apply a batch of changes |
| Receipts | `POST /api/receipts` (multipart, JPG/PNG/WebP/PDF ≤ 5 MB), `GET /api/receipts/link?path=` (5-minute signed link), `DELETE /api/receipts?path=` |

### How sync works

The web app keeps working on its own copy of the data (fast, and usable offline) and sends what changed.
After each edit it compares its data with the last copy the server confirmed and posts the difference:

```json
{ "bills": { "upsert": [ { "id": "b_x1", "name": "Rent", ... } ], "delete": [ "b_old" ] },
  "settings": { ... }, "household": { ... }, "removeHousehold": false, "account": { "configured": true } }
```

- Records use the web app's own ids, so the same batch sent twice (a retry) changes nothing.
- Every table is keyed by `(account_id, id)` and filtered to the signed-in login: another login's ids are never found.
- One batch is one transaction: if any value is invalid (e.g. an unknown category), nothing is saved and the API returns 400.
- Payments are append-only: once saved, only their receipt can be attached or removed.
- Other devices pick up changes when the app is opened, comes back into view, or once a minute while open.
- Conflicts: if two devices edit the same record, the last save wins.

Business rules (bill due dates, SIP completion, UPI categorisation) run in the web app, which works offline.

## Receipt storage

Receipts go to a **private** Supabase Storage bucket, `receipts`, under `{accountId}/…`. The API creates the bucket
on start-up. It needs the project's **secret key** (Project Settings → API Keys → `sb_secret_…`), kept in user-secrets only:

```bash
dotnet user-secrets set "Supabase:SecretKey" "sb_secret_..."
```

`/api/health` reports `"receipts": true` once it's set. The secret key must never go in the web app or in Git.

## Tests

```bash
cd api
dotnet test                      # API and sync tests on an in-memory database
LM_PG_TESTS=1 dotnet test        # also against the real database (a throwaway login, deleted afterwards)
```

## Migrations

```bash
cd api
dotnet ef migrations add <Name> -p src/LifeMaintenance.Infrastructure -s src/LifeMaintenance.Infrastructure -o Migrations
```
