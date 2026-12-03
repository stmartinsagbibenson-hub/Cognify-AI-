# Cognify rebuild progress

Updated 2026-12-03. Work is on `react-rebuild`; no changes have been made to `main`. The approved legacy-file cleanup is committed as `11349bc` and pushed to `origin/react-rebuild`.

## Phase status

Phases 1–13 are committed on `react-rebuild`:

| Phase | Commit |
| --- | --- |
| 1. React and Fastify skeletons | `4552db1` |
| 2. Auth and layout | `48ed60d` |
| 3. Overview | `f633ea8` |
| 4. Settings | `49d79b9` |
| 5. AI Tutor | `eb343ef` |
| 6. Practice and Mini Quiz | `ccf4428` |
| 7. JAMB Exams | `636391f` |
| 8. Flashcards | `108827d` |
| 9. Study Planner | `7743dab` |
| 10. Subjects and Topics | `8f24624` |
| 11. Pricing and Billing | `662a966` |
| 12. School Portal | `53893e1` |
| 13. Admin Panel | `45e744c` |

Phase 14 (production verification and approved cleanup) is implemented and code-verified. The manual browser interaction pass and Docker image build remain unverified. The migration plan has 13 numbered findings, although the request refers to 12; all 13 are tracked below.

## Phase 14 changes

- The root scripts now build and typecheck `api/` and `web/`, start both development servers together, and run the production smoke suite.
- Fastify serves `web/dist`, serves the React assets with content types, falls back to the SPA entry for browser routes, keeps unknown API/auth routes as JSON 404s, and keeps `/healthz` backed by SQLite.
- Docker builds both bundles and runs the Fastify API with the existing port and environment variable names. The default database path remains `/app/data/cognify.sqlite` in the container.
- The development API defaults to port 3000, matching the Vite proxy. Production reads environment variables injected by the host; it does not load the root `.env` file.
- Local development can explicitly enable verification and password-reset link logging with `DEV_LOG_AUTH_LINKS=true`; production always disables it. The API doctor reports the configured email provider without revealing credential values.
- API-local helper commands now cover `doctor`/`check-config`, `send-test-email`/`email:test`, `backup-db`/`db:backup`, `webhook:test`, and `smoke`; root npm scripts forward to them. These helpers use the React/Fastify API configuration and do not import old root server modules.
- The React intro is a timed, token-driven splash and does not request the legacy video; the approved root video was removed with the old browser app.
- The current visual direction uses milk/mint light surfaces with a faint diagonal line texture, and a lighter slate/green-gray dark theme. A quieter cool blue remains the primary accent, balanced by teal, green, coral, and amber semantic colors. Headings use self-hosted Fraunces Variable and UI/body text uses DM Sans Variable. Tokenized frosted glass is shared across navigation, controls, dashboard and feature cards, modals, and the exam timer; card fill stays opaque enough for reading, with reduced-transparency and unsupported-blur fallbacks. The desktop sidebar has an animated active route, responsive hover/focus states, and a custom Cognify book mark.
- The active sidebar highlight slides between routes, and mobile navigation opens as a compact glass drawer. Framer Motion uses the operating system's reduced-motion preference. The Overview shows the existing answered-question metric, saved per-subject quiz accuracy, local JAMB mock history, and the learner's saved planner goals; no sample dashboard activity is fabricated.
- The school Premium Plus plan setting now reads/writes the canonical key and accepts the legacy key as a fallback. School activity details and student active-day totals are returned in displayable forms.
- The README run instructions now describe the API/web split.

## Running the app

Use Node.js 22.13 or later.

```powershell
npm ci --prefix api
npm ci --prefix web
```

For local development, the API loads the root `.env` file. Start both services from the repository root with `npm run dev`, or separately with `cd api; npm run dev` and `cd web; npm run dev`. API helper commands can also be run from `api/`: `npm run doctor`, `npm run email:test -- you@example.com`, `npm run db:backup`, and `npm run webhook:test -- http://localhost:3000`. Fastify defaults to port 3000 and Vite defaults to port 5173; Vite proxies API requests to Fastify. Open `http://localhost:5173`.

For a production-mode local run, build first with `npm run build`, set the required production environment variables in the process environment, then run `npm start`. Fastify listens on `PORT` (default 3000) and serves `web/dist`. Production startup requires an HTTPS `APP_URL`, `HOST=0.0.0.0`, secure cookies, email settings, Google OAuth credentials, Groq credentials, and admin settings. `DATABASE_PATH` remains configurable; the container default is `/app/data/cognify.sqlite`.

Run `npm run typecheck`, `npm run build`, and `npm run smoke` from the root. The smoke suite starts the built API with an isolated temporary SQLite database and mocked email, AI, and Paystack providers; it removes only its own temporary directory after a normal run. Google OAuth is configured for the provider-availability check, but the OAuth sign-in flow is not exercised. Do not point the suite at a real database.

## Verification results

- `npm run typecheck` — passed for API source, the API email helper, and web.
- `npm run build` — passed for API and web after cleanup; the latest web build after the visual refresh transformed 2,699 modules.
- `npm run smoke` from `api/` — passed after cleanup in production mode. It checked development verification/password-reset link logging when mocked Resend delivery fails, production suppression even with `DEV_LOG_AUTH_LINKS=true`, password reset through the mocked email provider, startup config rejection before SQLite opens, `/healthz`, React assets and SPA routes, account login/profile/settings, overview and planner data, Tutor, practice, flashcards, Premium checkout, signed and rejected Paystack webhooks, admin unlock, school checkout, student access, forced password change, and structured school activity. Google OAuth was configured in the mock environment but OAuth sign-in itself was not exercised.
- The API-local doctor passed with dummy process environment values and dotenv loading disabled. The API-local test-email command passed against mocked Resend; no real email was sent. The API-local backup helper passed against an isolated temporary SQLite database. No live-database backup or real provider send was performed.
- The production smoke flows use mocked providers and fake test credentials; no live provider calls were made. The webhook signature validation and duplicate-event handling passed.
- The current API payment adapter accepts Paystack test mode only. Live payment support is open and must not be configured or used yet.
- Browser-based desktop/phone interaction checks for the listed screens were not completed. The HTTP smoke verifies route delivery and API behavior, but does not verify visual layout or button interactions. Computer Use could not determine the active Chrome URL and stopped; the optional keep-server smoke attempt also could not reach its loopback listener in this environment. Docker image build was not run because Docker is not installed.
- No live database/schema or files under `data/`, `backups/`, or `node_modules` were read or changed during this cleanup pass. All verification used isolated temporary databases and mocked providers.

## Plan findings audit

| # | Finding | Status |
| --- | --- | --- |
| 1 | Unauthenticated school workspace creation could crash | Fixed in the API route; smoke confirms an unauthenticated request returns 401. |
| 2 | Premium Plus Paystack setting key mismatch | Fixed with canonical key, legacy-key fallback, and test-mode environment override. Smoke exercises a generated individual test plan, the school environment override, and the signed school payment path. |
| 3 | Forced temporary password change had no UI | React modal is present; API flow passed smoke. Browser interaction was not manually verified. |
| 4 | `premium_plus` appeared as Free in the overview | Overview recognizes the school plan and presents unlimited access; code-reviewed. |
| 5 | Subject card actions were intercepted | React subject cards use separate topic, tutor, and sample-lesson actions; code-reviewed. |
| 6 | School table headers/activity details/active days were wrong | React table has matching columns; activity details are formatted; API counts active days. The structured activity path passed smoke. |
| 7 | JAMB navigation was missing on mobile | Shared navigation data renders on desktop and mobile; code-reviewed. |
| 8 | Apple OAuth cookie always used `Secure` | Apple OAuth now shares request-aware secure-cookie logic; code-reviewed, not exercised against Apple. |
| 9 | Billing pages did not follow the theme | React billing pages share the app-wide theme variables and preference context; code-reviewed. |
| 10 | Competing legacy navigation/data layers and JAMB placeholders | The rebuilt app uses React Router and API-backed data. JAMB still uses a local sample bank/history as described in the plan; no external JAMB question source is configured. |
| 11 | Overview showed hardcoded metrics | Overview metrics and week chart use API-backed study progress; smoke confirmed saved weekly minutes are returned. Practice sample questions remain an explicit fallback. |
| 12 | Monolithic files and dead backups | New React/Fastify code is split by feature. The user-approved legacy browser app, server modules, and named backup files were removed in `11349bc`; the `backups/` directory was preserved as requested. |
| 13 | Schema and validation logic was split | The rebuilt API centralizes SQLite access and request validation. The user-approved legacy root modules were removed; active root helper scripts forward to API-local scripts. |

## Approved old-file cleanup

The user approved deletion of the exact cleanup inventory. Commit `11349bc` removed `billing-original.css`, `school-dashboard.css`, `server.backup.mjs`, `scripts/smoke-test.backup.mjs`, `scripts/smoke-test.mjs.backup-20261129-231814`; the old browser app (`index.html`, `app.js`, `pages.js`, `styles.css`, `markdown.css`, `pages.css`, `intro.css`, `intro.js`, `billing.html`, `billing.js`, `billing.css`, root `favicon.svg`, and `cognify-intro.mp4`); and the old server modules (`server.mjs`, `config.mjs`, `env.mjs`, `database.mjs`, `auth-extras.mjs`, `email-provider.mjs`, `payment-provider.mjs`, and `check-config.mjs`).

The `backups/` directory, `.env`, `.env.example`, `.gitignore`, `data/`, `docs/`, `scripts/`, `Dockerfile`, `README.md`, `DEPLOYMENT.md`, and root `package.json` were preserved. `INSTALL.txt` remains outside the approved cleanup list and was not changed.
