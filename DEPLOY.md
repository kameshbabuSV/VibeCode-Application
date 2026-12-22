# Deploying KleanAspect for testers

| Piece | Where | Config in repo |
|---|---|---|
| Database, sign-in, receipts | Supabase (already running) | — |
| API (.NET 9) | Render web service, Docker, Frankfurt | `api/Dockerfile`, `render.yaml` |
| Web app (PWA) | Render static site | `render.yaml` |
| Android app | APK from PWABuilder (Trusted Web Activity) | `web/public/.well-known/assetlinks.json` |

Secrets (database password, `sb_secret_…` key) go only into Render's environment settings. Never put them in this repo or in the web app.

## 1. Render: create both services

1. Sign in at render.com with GitHub and allow access to this repository.
2. **New → Blueprint**, pick the repository and the branch to deploy. Render reads `render.yaml`.
3. Render asks for the values marked `sync: false`. You don't know the two `onrender.com` addresses yet: put a placeholder in `Cors__Origins` and `VITE_API_URL`, then fix them in step 4.

**livsync-api**

| Key | Value |
|---|---|
| `ConnectionStrings__Default` | Supabase → Connect → **Session pooler** string, with the password left out (`...;Username=postgres.<ref>;SSL Mode=Require`) |
| `Database__Password` | the database password |
| `Supabase__Url` | `https://<ref>.supabase.co` |
| `Supabase__SecretKey` | `sb_secret_…` |
| `Cors__Origins` | the web address, e.g. `https://livsync-web.onrender.com` |

Use the **session pooler** string, not the direct connection: the direct one needs IPv6, and Render doesn't support it.

**livsync-web**

| Key | Value |
|---|---|
| `VITE_API_URL` | the API address, e.g. `https://livsync-api.onrender.com` |
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (public) |

`VITE_*` values are baked in at build time. After changing one, use **Manual Deploy → Clear build cache & deploy**. If the Supabase values are missing, the site falls back to the demo sign-in.

4. When both services are up, put the real addresses into `Cors__Origins` and `VITE_API_URL`, then redeploy.
5. Check that `https://<api>/api/health` returns `{"status":"ok","database":true,"receipts":true}`.

On start-up the API applies any pending database migrations (`Database__MigrateOnStartup=true`) and keeps its encryption keys in the `data_protection_keys` table. Restarts don't ask anyone for their PIN again.

The free API instance sleeps after 15 minutes without traffic, and the first request after that takes about 30 to 50 seconds. The Starter plan ($7 a month) keeps it awake. The static site never sleeps.

## 2. Supabase settings

- **Authentication → URL Configuration:** set the Site URL to the web address, and add it under Redirect URLs (`https://livsync-web.onrender.com/**`).
- **Authentication → Emails → SMTP Settings:** turn on custom SMTP. The built-in sender is for testing only: it is heavily rate-limited and may only send to your own team's addresses. Options:
  - Resend (free tier, needs a domain you own)
  - Gmail with an app password (`smtp.gmail.com`, port 465; fine for a small circle)
- **Email templates:** change the wording to say KleanAspect.

## 3. Android APK

1. Open pwabuilder.com and enter the web address. It reads the manifest and service worker.
2. **Package for stores → Android**, and keep the package ID it suggests (or set one, e.g. `app.kleanaspect.twa`). Download the zip.
3. The zip contains the APK, the **signing key** and an `assetlinks.json`.
   - Back up the key and its passwords somewhere safe. Without the key you can't ship updates to the same app.
   - Never commit the key.
4. Copy the package ID and the SHA-256 fingerprint into `web/public/.well-known/assetlinks.json`, then push. Check that `https://<web>/.well-known/assetlinks.json` shows them.
   - Without this step the app still works, but it shows a browser address bar.
5. Send the APK to testers. They allow "install unknown apps" for the app they open it from.

Using a custom domain later changes the address the APK is tied to, so rebuild the APK if you move.

## 4. Smoke test

- Sign up a new account on a phone, get the code by email, and create two profiles with PINs.
- Add a bill on the phone, then check it appears on the web after a refresh; the same the other way round.
- Upload a receipt, import a UPI statement, and try a bill's UPI pay link.
- Restart the API from Render, then check you stay signed in to your profile.
