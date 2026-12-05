# Cognify

Cognify is a student learning platform with a personalized dashboard, subject lessons, daily study planning, practice quizzes, AI-generated flashcards, and step-by-step AI tutoring. Free accounts work without a payment method. Premium adds unlimited AI tutoring and AI-generated study sets. New profiles verify their email before signing in.

For persistent storage, production environment settings, provider dashboards, and rollback guidance, see [DEPLOYMENT.md](DEPLOYMENT.md). The release smoke checks are tracked in [PRELAUNCH_CHECKLIST.md](PRELAUNCH_CHECKLIST.md).

## Run the app

Cognify uses Node.js 22.13 or later and has a React/Vite frontend in `web/` with a Fastify API in `api/`.

1. Install the API and frontend dependencies with `npm ci --prefix api` and `npm ci --prefix web`.
2. Copy `.env.example` to `.env` for local development if it does not already exist. The API loads this root file outside production; production reads environment variables injected by the host.
3. Create a Google OAuth 2.0 Web application client. Set the local callback URI to `http://localhost:3000/auth/google/callback`, then add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the local environment. Cognify derives the callback URI from `APP_URL`.
4. Add a Groq API key to `GROQ_API_KEY` for live AI answers, practice questions, and flashcards.
5. Run `npm run dev` to start Fastify on port 3000 and Vite on port 5173, or run `npm run dev:api` and `npm run dev:web` separately.
6. Open [http://localhost:5173](http://localhost:5173) in development. Vite proxies API requests to Fastify.

### Local API helpers

Run the API helpers from `api/` with `npm run doctor`, `npm run send-test-email -- you@example.com`, `npm run backup-db`, `npm run webhook:test -- http://localhost:3000`, or `npm run smoke`. Aliases are `check-config`, `email:test`, and `db:backup`. The same helpers are available through root npm scripts. The doctor reports provider readiness without printing credential values. `npm run smoke` uses isolated SQLite files and mocked providers; it does not use the root server or browser app.

For an isolated helper command that must not load the root `.env`, set `COGNIFY_SKIP_DOTENV=true` in that command's environment. The smoke suite sets this for its development-only auth-link check. Normal local development continues to load `.env` from the repository root.

For a production build, run `npm run typecheck` and `npm run build`, provide the required production environment variables, then run `npm start`. Fastify serves `web/dist`, provides the SPA route fallback, and exposes `/healthz`. The Dockerfile builds the API and web bundles without copying the legacy root app or server. The optional Apple, Termii, and school Premium Plus settings are documented in `.env.example` and `DEPLOYMENT.md`.

Google sign-in requests only the OpenID Connect `openid email profile` scopes. The server checks Google's signed identity token before creating or linking a Cognify profile. See Google's [OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect) and [web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).

The API validates its required production settings at startup. It also requires Resend and admin settings before accepting production traffic.

Without a Groq key, the dashboard, planner, lessons, and sample quizzes remain available. The tutor shows preview explanations. Without Paystack keys, free accounts work and the pricing page explains that checkout is not configured.

## Email verification and delivery

Signup checks email syntax in the browser and server, then sends a single-use verification link through Resend. The link expires after 24 hours. Unverified profiles cannot sign in; students can request a fresh link from the signup flow. Existing profiles are treated as verified when this migration is applied.

1. Create a [Resend account](https://resend.com/) and add a sending domain you control.
2. Add the DNS records Resend provides and wait until the domain is verified.
3. Create a Resend API key. Put it in `RESEND_API_KEY` in `.env`.
4. Set `EMAIL_FROM` to a sender on that verified domain, for example `Cognify <hello@yourdomain.com>`.
5. Keep `EMAIL_PROVIDER=resend` and restart Cognify. New profile creation is disabled until email delivery is configured.

Resend sends verification and welcome messages through its [email API](https://resend.com/docs/api-reference/emails/send); keep the API key in the server environment and never put it in browser code. Verification tokens are stored as hashes and removed after use or expiry.

For local development, set `DEV_LOG_AUTH_LINKS=true` in the root `.env`, then start the API with `cd api` and `npm run dev`. Verification and password-reset links print in that API terminal as `[dev] Email verification link ...` and `[dev] Password reset link ...`. The option defaults to off, works only in development, and is always off in production even if the variable is set to `true`. If Resend is configured, the API still attempts email delivery. Keep terminal links private because each contains a single-use token.

Students can request a password reset from the sign-in window. Reset links are single-use, expire after one hour, and signing in is required again on every device after a password change. This uses the same Resend sender configuration.

## Plans and usage

- New accounts start on Free with 15 AI uses every 30 days. One use is a successful tutor answer, generated practice set, or generated flashcard set. Change the initial value with `FREE_USAGE_LIMIT` or update it later from `/admin`.
- The use limit is checked and reserved in SQLite on the server before an AI request. Successful results are recorded; failed upstream requests release the reservation.
- Premium removes the free AI cap while the subscription is active. A cancellation takes effect at the end of the paid period; provider expiry or a terminal cancellation returns the account to Free.
- The dashboard displays the plan and remaining usage. Use **Plans** at `/pricing` and **My subscription** at `/subscription` to upgrade or manage a subscription.
- The first run creates `data/cognify.sqlite` with users, sessions, subscriptions, payments, usage records, webhook receipts, and settings. Existing `data/accounts.json` accounts and valid sessions are migrated automatically and the original file is kept as a backup.
- The first values of `FREE_USAGE_LIMIT` and `PREMIUM_PRICE_NGN` initialize the database settings. An administrator can change them from `/admin`; those settings persist in SQLite. A changed Premium price creates a new Paystack plan for future subscriptions; current subscribers keep the amount in their existing plan.

## Paystack setup

Cognify uses Paystack for hosted checkout so the app never receives or stores raw card numbers. Paystack supports cards across its markets; Nigerian Verve cards and bank direct debit are available where enabled for the merchant and customer. Subscription renewals use recurring card or eligible Nigerian bank-debit authorization. Availability depends on your Paystack account and enabled payment channels. See Paystack’s [subscription guide](https://paystack.com/docs/payments/subscriptions/) and [payment channels](https://paystack.com/docs/payments/payment-channels/).

1. **Configure the intended mode.** Local development can use `PAYSTACK_MODE=test` with an `sk_test_...` key. Production rejects test mode and requires `PAYSTACK_MODE=live`, a matching `sk_live_...` secret, and a live webhook signing secret beginning with `whsec_`.
2. **Keep secrets server-side.** Cognify initializes hosted checkout from the API and redirects the browser to Paystack; it does not require a public key in frontend configuration.
3. **Set up the live webhook.** In Paystack Dashboard > Developers > API configuration, create a live webhook signing secret and set the webhook URL to `https://cognify-ai-r1xs.onrender.com/api/paystack/webhook`. Cognify validates the timestamped signature on the raw body and verifies successful transactions with Paystack before granting access.
4. **Verify real production credentials before launch.** The local smoke suite uses mocked provider responses and mock-only credentials; it proves no real transaction. Deploy the live settings, confirm the Paystack dashboard accepts them, and complete an owner-controlled payment before announcing live billing.

The API provider adapter is in `api/src/services/payment.ts`; entitlements, usage accounting, payment history, and subscriptions remain provider-independent SQLite records. The production payment path is implemented, but live billing remains unverified until the owner configures and checks the real Paystack credentials and webhook.

## Admin access

Create the admin sign-in account while Cognify is still private, set `ADMIN_EMAIL` in the host's secret settings, and set `ADMIN_ACCESS_KEY` to a private random secret (for example, generate 32 random bytes with `openssl rand -hex 32`). Restart the server, sign in with that account, open `/admin`, and enter the key. Cognify checks it with a constant-time comparison, rate-limits unlock attempts, clears the field after submission, and uses a short-lived HttpOnly grant cookie for admin requests. The admin page shows users, plans, usage, subscription state, payment history, active subscriptions, and suspend/restore controls. Keep `.env` and the database private and back up the database securely.

For backup, migration, rollback, provider test scripts, and Docker deployment, use [DEPLOYMENT.md](DEPLOYMENT.md).

## Existing app features

- Responsive desktop and mobile student dashboard
- Personalized subject cards with selections across science, arts and humanities, and commercial and finance subjects
- AI tutor chat with subject and explanation-level preferences
- Five-question practice rounds with Groq-generated questions and built-in samples as fallback
- Groq-generated flashcard sets with editable previews, account-synced decks, due reviews, and growing recall intervals
- Editable study plan, progress chart, saved display name, and learner settings
- HTTP-only account sessions and salted scrypt password hashes
- Single-use password reset links sent through the configured email provider; resets expire after one hour and sign out existing sessions
- Server-side rate limiting and input validation for AI endpoints

Study-plan checkmarks, custom goals, and chat history stay in the current browser and are separated by account. Flashcard decks are saved with the student account in SQLite and synced across devices, with a browser copy for offline access. On first sign-in after this update, an existing student's browser deck is copied to the account if no server deck exists. Use a persistent database volume in production so account decks survive deployments.
