# KleanAspect: to do later

Noted on 24 Dec 2026. Most important first.

## Privacy policy and terms pages

Two public pages, `/privacy` and `/terms`, readable without signing in, like `/delete-account`.

**Needed from Kamesh first**
- **Who runs the app:** an individual (name shown publicly), a registered business name, or "the KleanAspect team" for now.
- **Contact email for privacy questions**, for example support@kleanaspect.app once the domain is set up.
- **City and state**, for "governed by the laws of India, courts of ___".

**Privacy policy covers**
- **What's collected:** login email, names, PINs (stored scrambled), bills, payments, salaries, SIPs, vehicles, documents and receipts, imported UPI statements, and devices registered for notifications.
- **Who processes it:**
  - Supabase: database, login and file storage, in Frankfurt.
  - Render: hosting, in Frankfurt.
  - Resend: email.
  - Google, Apple and Mozilla: they deliver notifications and only see the notification text.
- **Use:** running the app and sending reminders. No ads, no selling data, no tracking.
- **Household sharing:** shared items are visible to members; private items only reach their owner.
- **Retention and deletion:** data is kept until the account is deleted, and deletion removes everything, including receipts.
- **DPDP Act 2023:** rights, a complaints contact, and an 18+ age limit.

**Terms cover**
- The app is a tracker only and never moves money; it isn't financial advice.
- No guarantee that a reminder is never late or missed.
- You're responsible for your login.
- Accounts can be suspended for abuse.
- Liability is limited.

**Also**
- Links from sign-in, sign-up ("By creating an account you agree to…"), Settings and the delete-account page.
- A "Last updated" date on both pages.
- Record when each account agreed.
- Have a lawyer review before a public launch or the Play Store.

## Security
- [x] Turn on RLS on the live Supabase database and turn off the Data API. (Done 24 Dec. Repeat on livsync-dev if wanted.)
- [x] Tighten Supabase Auth: sign-in limit 60, codes 15, sign-ups 15 per 5 minutes; passwords of 12+ characters with all four kinds; codes expire after 15 minutes. (Done 24 Dec.)
- [x] Limit requests on our API: PIN, sensitive actions, uploads and a general limit. (Branch feature/api-rate-limits.)
- [ ] CAPTCHA (Cloudflare Turnstile) on sign-in, sign-up and forgot password. Turn it on in Supabase only after the app sends the token.
- [ ] Make the API turn RLS on for every table at start-up, so new tables can't be missed.
- [ ] Add error tracking (Sentry, free tier).

## Setup
- [ ] Set up Resend: domain `send.kleanaspect.app`, then `Reminders__ResendApiKey` and `Reminders__EmailFrom` in Render.
- [ ] Change the Supabase email templates to say KleanAspect.
- [ ] Register kleanaspect.com and kleanaspect.app (Cloudflare), and point the custom domain at Render.

## Product
- [ ] Dashboard prompt: "Turn on reminders for this phone", shown until it's turned on.
- [ ] Restore from a backup (import an export).
- [ ] Per-item notification time for subscriptions, documents, savings and custom reminders.
- [ ] Income tracking, for "how much is left this month".
- [ ] Skip stock-market holidays for daily SIPs.
- [ ] Record auto-debit SIP instalments on the server during the 5-minute check, not only when the app is opened.
- [ ] Calendar subscription link, so new bills appear automatically.
- [ ] Easier quick start for a new, empty account.
- [ ] Invite a partner by link to use their own phone.
- [ ] Suggest subscriptions found in UPI history.
- [ ] Play Store listing (PWABuilder, assetlinks.json; easier after the custom domain).
- [ ] Paid plans.
