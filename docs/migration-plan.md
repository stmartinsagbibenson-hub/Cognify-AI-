# Cognify — Full Project Analysis & Migration Plan

---

## STEP 1: Project Analysis

### 1. Folder Structure (in simple terms)

```text
cognify/
├── .env                    # Your secret keys and settings (never shared)
├── .env.example            # Template showing what keys you need
├── .gitignore              # Tells Git to skip node_modules, data, .env
├── .dockerignore           # Same idea, for Docker image builds
│
├── server.mjs              # Main Node server (2,277 lines) — handles API, auth, billing, AI, static files
├── config.mjs              # Reads .env and validates startup settings (strict in production)
├── env.mjs                 # Tiny manual .env file loader (reads .env into process.env)
├── database.mjs            # Opens SQLite, creates 15 core tables, seeds settings, migrates accounts.json
├── auth-extras.mjs         # Phone SMS OTP (Termii) + Apple Sign-In + creates phone_otps table
├── email-provider.mjs      # Sends emails via Resend (verification, welcome, password reset)
├── payment-provider.mjs    # Talks to Paystack for plans, checkouts, cancellations, webhook signatures
├── check-config.mjs        # "npm run doctor" — checks local .env configuration
│
├── index.html              # Main study app HTML shell (425 lines)
├── app.js                  # Main frontend script (2,435 lines) for dashboard, tutor, flashcards, planner, quiz
├── pages.js                # Overlay script (588 lines) adding hash routing, JAMB exams, topic picker, settings tabs, Apple/Phone UI
├── styles.css              # Main app styles (includes frosted-glass surfaces, color palettes, dark mode, flashcards)
├── markdown.css            # Styling for AI tutor answers (headings, code blocks, tables, math)
├── pages.css               # Styles for JAMB exams, Practice landing page, subject topics, settings tabs, alt auth
├── intro.css               # Full-screen intro splash styling
├── intro.js                # Plays cognify-intro.mp4 on load (skipped if reduced-motion is set)
│
├── billing.html            # Single HTML shell (850 lines) shared by Pricing, Subscription, Payment Result, School Portal, Admin
├── billing.js              # Frontend script (1,647 lines) for all 5 billing/school/admin views
├── billing.css             # Styles for billing, school SaaS portal, and admin (2,699 lines)
├── billing-original.css    # ⚠️ Dead backup file in root (unreadable/corrupted text)
├── school-dashboard.css    # ⚠️ Orphaned CSS (916 lines) — not linked in any HTML or server route
│
├── favicon.svg             # App icon
├── cognify-intro.mp4       # Intro video played at startup
├── package.json            # Project scripts & Node engine (>=22.13); zero npm dependencies
│
├── Dockerfile              # Docker container config (Node 22 slim, port 3000)
├── DEPLOYMENT.md           # Production hosting, proxy, backup, and Paystack setup guide
├── PRELAUNCH_CHECKLIST.md  # Launch checklist & local smoke test status
├── README.md               # Project overview & setup steps
├── INSTALL.txt             # Short notes from the Premium Plus backend update
│
├── data/                   # Runtime data
│   ├── cognify.sqlite      # Live SQLite database (+ -wal and -shm files)
│   ├── accounts.json       # Legacy JSON users imported once on startup
│   └── *.log               # Server runtime logs
│
├── scripts/                # Utility & test scripts
│   ├── backup-db.mjs       # Online SQLite backup using VACUUM INTO + integrity_check
│   ├── provider-mocks.mjs  # Mocks Resend, Groq, Paystack, Google during smoke tests
│   ├── send-test-email.mjs # Sends a single test email through Resend
│   ├── send-test-webhook.mjs # Sends a signed test Paystack webhook twice
│   ├── smoke-test.mjs      # Automated end-to-end API & SQLite smoke tests
│   └── smoke-test.backup*.mjs # ⚠️ Unused backup copies
│
├── backups/                # ⚠️ Old billing-separation snapshot folder
└── server.backup.mjs       # ⚠️ Old full backup of server.mjs (unused)
```

> [!NOTE]
> **For someone new to React:** Right now, Cognify has **no build step or frontend framework**. The Node server reads plain HTML, JS, and CSS files directly from disk and sends them to the browser, and `pages.js` patches extra features onto `index.html` at runtime by editing the DOM. Moving to **React + Vite** lets each screen become a clean, self-contained component without scripts fighting over the DOM.

---

### 2. Every Page & What It Does

Cognify currently uses **2 HTML files** that behave like **12+ separate screens**:

#### `index.html` — The Main Study App (plus `app.js` + `pages.js` + `intro.js`)
Served at `/` and `/index.html`. Uses hash URLs (`#home`, `#subjects`, `#practice`, `#planner`, `#flashcards`, `#exams`) managed by `pages.js`.

| Screen / Component | Location / Hash | What it does |
|---|---|---|
| **Intro Splash** | Overlay on load | Plays `cognify-intro.mp4` full-screen on entry (`intro.js`) until ended or 30s timeout. |
| **Sign-up / Login Gate** | Modal (`#accountModal`) | Blocks the app until signed in. Supports email/password (Individual or School Admin), email verification + resend, password reset request, Google OAuth, Apple Sign-In, and Phone SMS OTP (`pages.js`). When signed in, shows profile summary, plan status, and sign out. |
| **Password Reset** | Modal (`#passwordResetModal`) | Triggered from `#resetPassword=...` email link; lets users set a new 10–128 char password. |
| **Overview** | `#home` | Greeting + date, Hero card ("Ask your AI tutor"), JAMB practice promo banner (`pages.js`), 3 stat cards (weekly study time, quiz accuracy, streak), weekly bar chart ("This week" / "Last week" toggle), plus the right column (Today's plan, Plan/Usage card, Tutor card, Mini quiz card, Daily reminder quote). |
| **My Subjects & Topic Picker** | `#subjects` | Displays cards for your chosen subjects. Clicking a card opens `#topicsView` (`pages.js`), listing curriculum topics for that subject (or a custom topic input) which auto-submits a lesson prompt to the AI Tutor. *(Note: `app.js` also contains `#lessonModal` for 4 sample lessons, currently shadowed by `pages.js`.)* |
| **Practice** | `#practice` | Landing page (`pages.js`) linking to **Mini quiz** (5-question quiz in `#quizModal`, Groq-generated or offline sample fallback) and **JAMB exam practice**. |
| **JAMB Exams** | `#exams` | Full mock exam interface added by `pages.js`. Supports Full Mock (180 questions, 120 min) or Quick Practice (40 questions, 30 min), compulsory Use of English + 3 subjects (with 4 course presets: Medicine, Engineering, Law, Accounting), live timer, question grid palette, flagging, confirm-submit dialog, results breakdown out of 400, answer review, and local history (`cognifyExamHistory`). Currently uses sample placeholder questions (`getQuestions()`). |
| **Study Planner** | `#planner` | Today's Plan checklist (3 default tasks + custom personal goals) and weekly learning minutes chart. Syncs with `/api/study/workspace` and caches in `localStorage`. |
| **Flashcards** | `#flashcards` | Active-recall review player ("Need another look" vs "Got it" spaced repetition up to 30 days), Groq AI flashcard generator (3, 5, or 8 cards with editable preview), manual create/edit/delete form, and subject filter. Syncs with `/api/flashcards`. |
| **AI Tutor** | Drawer (`#tutorPanel`) | Slide-over chat drawer (`data-nav="tutor"`) with subject selector, markdown/table/code/math rendering, starter prompts, preview offline answers (`explainOffline`), and local chat history (`cognify-chat`). |
| **Settings** | Modal (`#settingsModal`) | Restructured into two tabs by `pages.js`: **Preferences** (display name, tutor explanation level, subject checkboxes across 3 categories) and **Appearance** (Light / Dark / Custom mode, 5 color palettes, custom hex picker). |

#### `billing.html` — Plans, Billing, School Portal & Admin (plus `billing.js`)
One HTML file served across multiple URLs; `billing.js` reads `window.location.pathname` and `window.location.hash` to show the matching view.

| URL Path | What it shows |
|---|---|
| `/pricing` | Three plan cards: **Free** (₦0), **Premium** (monthly, dynamically priced), and **Premium Plus** (₦75,000/yr for schools). Hides/redirects cards based on `accountType` (`school_admin` sees only Premium Plus; `school_student` is redirected to `#schoolWorkspace`). |
| `/subscription` | Individual subscription summary, AI usage counters, renewal/expiry dates, cancel renewal button, and last 30 payments. |
| `/subscription#schoolWorkspace` | School Portal with 3 states: **Setup Panel** (create school workspace), **School Admin Dashboard** (institution overview, 50-student capacity meter, annual checkout, create student account + copy temp password, student management table, student activity feed), and **School Student View** (shows school name & active/inactive status). |
| `/payment/success` & `/payment/failure` | Post-Paystack callback screen; polls `/api/schools/checkout-status` and `/api/billing/checkout-status` every 2.2s (up to 24 tries) until payment verifies. |
| `/admin` | Two-step Admin Control Room (admin email session + `ADMIN_ACCESS_KEY` cookie unlock): edit free AI limit and monthly Premium price, view all users + suspend/restore access, view active subscriptions, and inspect last 100 payments. |

---

### 3. Every Server Route / API

#### Static File Serving (`server.mjs`)
| Route | Method | Serves |
|---|---|---|
| `/`, `/index.html` | GET / HEAD | `index.html` |
| `/pricing`, `/subscription`, `/payment/success`, `/payment/failure`, `/admin` | GET / HEAD | `billing.html` |
| `/styles.css`, `/billing.css`, `/markdown.css`, `/pages.css`, `/intro.css` | GET / HEAD | CSS stylesheets |
| `/app.js`, `/billing.js`, `/pages.js`, `/intro.js` | GET / HEAD | Browser JS files |
| `/favicon.svg`, `/cognify-intro.mp4` | GET / HEAD | SVG icon and MP4 intro video |

#### Health Check
| Route | Method | Purpose |
|---|---|---|
| `/healthz` | GET | Runs `SELECT 1` on SQLite and returns `{"status":"ok"}` or `503` |

#### Authentication & Accounts (`server.mjs` + `auth-extras.mjs`)
| Route | Method | Purpose |
|---|---|---|
| `/api/auth/providers` | GET | Returns configured sign-in options: `{ google, apple, phone }` |
| `/api/auth/session` | GET | Returns `{ profile }` (with school info & billing summary) or `null` |
| `/api/auth/signup` | POST | Create account (`individual` or `school_admin`) and send Resend verification email |
| `/api/auth/login` | POST | Sign in with email + password (`scrypt` + `timingSafeEqual`), sets `cognify_session` cookie |
| `/api/auth/logout` | POST | Deletes session from SQLite and clears cookie |
| `/api/auth/verify-email` | POST | Verifies email token hash, sends welcome email |
| `/api/auth/resend-verification` | POST | Re-sends verification link (60s cooldown) |
| `/api/auth/request-password-reset` | POST | Emails single-use 1-hour reset token |
| `/api/auth/reset-password` | POST | Validates reset token, updates password, clears all sessions |
| `/api/auth/change-temporary-password` | POST | Lets school students with `mustChangePassword` set a permanent password |
| `/auth/google/start` | GET | Starts Google OAuth 2.0 PKCE flow (`cognify_google_oauth` cookie) |
| `/auth/google/callback` | GET | Verifies Google ID token (RS256 JWKS), links/creates user, sets session cookie |
| `/auth/apple/start` | GET | Starts Apple Sign-In flow (`cognify_apple_oauth` cookie) |
| `/auth/apple/callback` | POST | Handles Apple `form_post`, verifies RS256 ID token + nonce, sets session cookie |
| `/api/auth/phone/send` | POST | Sends 6-digit SMS OTP (10 min expiry, rate & daily limits) |
| `/api/auth/phone/verify` | POST | Verifies SMS OTP (max 5 attempts), creates/finds phone user, sets session cookie |

#### Profile, AI Features & Data Sync
| Route | Method | Purpose |
|---|---|---|
| `/api/profile` | POST | Updates `name`, `level` (`simple`/`balanced`/`deep`), and `subjects` |
| `/api/status` | GET | Returns `{ configured: boolean, provider: "Groq" }` |
| `/api/tutor` | POST | Sends chat history + prompt to Groq Responses API; reserves/consumes 1 AI usage |
| `/api/quiz/questions` | GET | Generates 1–10 strict-JSON MCQs via Groq; reserves/consumes 1 AI usage |
| `/api/flashcards/generate` | POST | Generates 3, 5, or 8 strict-JSON flashcards via Groq; reserves/consumes 1 AI usage |
| `/api/flashcards` | GET / PUT | Loads or replaces the user's flashcard deck (max 500 cards) in `flashcard_decks` |
| `/api/study/workspace` | GET / PUT | Loads or saves custom tasks, completion state, and learning progress in `study_workspaces` |

#### Individual Billing & Webhooks
| Route | Method | Purpose |
|---|---|---|
| `/api/billing/pricing` | GET | Public plan configuration (Free limit, Premium NGN price, Premium Plus info) |
| `/api/billing/status` | GET | Current user's plan, usage counters, and subscription dates |
| `/api/billing/history` | GET | Last 30 payment rows for the signed-in user |
| `/api/billing/checkout` | POST | Creates/ensures monthly Paystack plan and initializes checkout URL |
| `/api/billing/checkout-status` | GET | Verifies pending transaction `?reference=` against Paystack |
| `/api/billing/cancel` | POST | Calls Paystack `/subscription/disable` and sets `cancel_at_period_end=1` |
| `/api/paystack/webhook` | POST | Verifies HMAC-SHA512 signature over raw body, queues in `webhook_events`, returns `200 ok` immediately, processes retries asynchronously |

#### School Management (Premium Plus)
| Route | Method | Purpose |
|---|---|---|
| `/api/schools/workspace` | POST | Creates a `school_workspaces` row (intended for `school_admin`) |
| `/api/schools/status` | GET | Returns admin workspace summary or student school membership status |
| `/api/schools/checkout` | POST | Ensures annual school plan and starts Paystack checkout |
| `/api/schools/checkout-status` | GET | Verifies school checkout `?reference=` and activates workspace on success |
| `/api/schools/students` | GET | Lists enrolled school students, quiz/lesson progress, and last active timestamp |
| `/api/schools/students` | POST | Creates a `school_student` user (up to 50 active) + temporary password |
| `/api/schools/students/:id` | DELETE | Removes student from `school_members` and clears their sessions |
| `/api/schools/students/:id/access` | POST | Activates or deactivates a student in `school_members` |
| `/api/schools/students/:id/reset-password` | POST | Generates a new temporary password and sets `must_change_password=1` |
| `/api/schools/activity` | GET | Returns up to 200 recent `school_activity` log entries for the school |

#### Global Admin
| Route | Method | Purpose |
|---|---|---|
| `/api/admin/unlock` | POST | Validates `ADMIN_EMAIL` user + `ADMIN_ACCESS_KEY`, sets 30-min `cognify_admin` cookie |
| `/api/admin/overview` | GET | Returns settings, all users, last 100 individual payments, and active individual subscriptions |
| `/api/admin/settings` | POST | Updates `free_usage_limit` and `premium_price_minor` in `app_settings` |
| `/api/admin/users/:id/access` | POST | Suspends or restores a user account |

---

### 4. External Services & Where Keys Are Read

All secrets are loaded into `process.env` via `env.mjs` from `.env` and read strictly on the server:

| Service | Purpose | Environment Variables |
|---|---|---|
| **Google OAuth 2.0** | Sign in with Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (deprecated: `GOOGLE_REDIRECT_URI`) |
| **Apple Sign-In** | Sign in with Apple | `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` |
| **Groq** (`api.groq.com`) | AI tutor, quiz questions, flashcards | `GROQ_API_KEY`, `GROQ_MODEL` (default: `openai/gpt-oss-120b`) |
| **Resend** (`api.resend.com`) | Verification, welcome & password reset emails | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM` |
| **Paystack** (`api.paystack.co`) | Individual & School checkouts, cancellations, webhooks | `PAYMENT_PROVIDER`, `PAYSTACK_MODE`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_CODE`, `PAYSTACK_PREMIUM_PLUS_PLAN_CODE` |
| **Termii** (`api.ng.termii.com`) | SMS OTP codes (plus `console` dev mode) | `SMS_PROVIDER`, `TERMII_API_KEY`, `TERMII_SENDER_ID`, `TERMII_BASE_URL`, `TERMII_CHANNEL`, `SMS_DAILY_LIMIT`, `OTP_SECRET` |

App/Admin env vars also read by `config.mjs`, `database.mjs`, and `server.mjs`:
`NODE_ENV`, `HOST`, `PORT`, `APP_URL`, `PUBLIC_APP_URL`, `DATABASE_PATH`, `TRUST_PROXY`, `COOKIE_SECURE`, `ADMIN_EMAIL`, `ADMIN_ACCESS_KEY`, `FREE_USAGE_LIMIT`, `PREMIUM_PRICE_NGN`, `PREMIUM_PLUS_PRICE_NGN`, `ALLOW_PRODUCTION_TEST_EMAIL`, `SKIP_LEGACY_ACCOUNT_IMPORT`, `SMOKE_CAPTURE_PATH`.

> [!WARNING]
> **Missing from `.env.example`:** Variables for **Apple Sign-In** (`APPLE_*`), **Termii SMS** (`SMS_PROVIDER`, `TERMII_*`, `OTP_SECRET`, `SMS_DAILY_LIMIT`), and **Premium Plus** (`PREMIUM_PLUS_PRICE_NGN`, `PAYSTACK_PREMIUM_PLUS_PLAN_CODE`) are read by the backend but undocumented in `.env.example`.

---

### 5. Issues Found (Broken, Duplicated, or Messy)

#### 🔴 Confirmed Bugs

1. **Null-dereference crash in `createSchoolWorkspace`** ([server.mjs#L1451-L1458](file:///C:/Users/HomePC/dev/cognify/server.mjs#L1451-L1458)): Checks `user.accountType !== "school_admin"` *before* checking `if (!user)`. Any unauthenticated `POST /api/schools/workspace` throws a `TypeError` (HTTP 500 instead of 401).
2. **Paystack Premium Plus plan setting key mismatch** ([database.mjs#L441-L490](file:///C:/Users/HomePC/dev/cognify/database.mjs#L441-L490) vs [server.mjs#L1431-L1439](file:///C:/Users/HomePC/dev/cognify/server.mjs#L1431-L1439)): `database.mjs` reads `PAYSTACK_PREMIUM_PLUS_PLAN_CODE` and saves it under **`paystack_premium_plus_plan_code`**, whereas `server.mjs` reads/writes **`premium_plus_paystack_plan_code`**. As a result, `PAYSTACK_PREMIUM_PLUS_PLAN_CODE` from `.env` is silently ignored.
3. **No UI for forced temporary password change (`mustChangePassword`)**: The backend requires new/reset school students to call `POST /api/auth/change-temporary-password` before using AI (`403 must_change_password`), and smoke tests verify it, but **`app.js`, `index.html`, `pages.js`, and `billing.js` have zero UI for this**. School students cannot unblock themselves in the browser.
4. **Main dashboard billing widget breaks for `premium_plus` school students** ([app.js#L180-L201](file:///C:/Users/HomePC/dev/cognify/app.js#L180-L201)): `syncBillingUI` only checks `billing.plan === "premium"`. Because school students get `plan: "premium_plus"` with `usageLimit: null` and `usageRemaining: null`, the UI shows **"Free plan"** and **`"X / null uses used · null left"`**.
5. **Subject card clicks hijack "Ask your tutor" and "View sample lesson"** ([pages.js#L191-L200](file:///C:/Users/HomePC/dev/cognify/pages.js#L191-L200)): `pages.js` attaches a **capture-phase** click listener on `#subjectGrid` with `ev.stopPropagation()`. Clicking anywhere inside a subject card opens the topic picker, making `app.js`'s per-card buttons (`openLesson`, `openTutor`) unreachable.
6. **School Students table headers are shifted & activity shows `[object Object]`** ([billing.html#L581-L595](file:///C:/Users/HomePC/dev/cognify/billing.html#L581-L595), [billing.js#L525-L640](file:///C:/Users/HomePC/dev/cognify/billing.js#L525-L640), [server.mjs#L1549](file:///C:/Users/HomePC/dev/cognify/server.mjs#L1549)):
   - The `<thead>` defines 6 columns (`Student | Email | Status | Activity | Progress | Actions`), while `renderSchoolStudents` puts Name+Email together in col 1, then Status, Quiz score, Lessons, Last Active Date, Actions — misaligning every middle header, and `emptyTableRow(5, ...)` uses the wrong `colspan`.
   - `loadSchoolActivity` sets `description.textContent = item.details || ...`, where `item.details` is a parsed JSON object from `/api/schools/activity`, rendering **`[object Object]`** in the UI.
   - `listSchoolStudents` converts `progress.activeDays` (an array of date strings) using `Number(progress.activeDays || 0)`, returning **`NaN`** once any day is recorded.
7. **JAMB Exams missing from mobile navigation** ([pages.js#L54-L61](file:///C:/Users/HomePC/dev/cognify/pages.js#L54-L61), [index.html#L269-L275](file:///C:/Users/HomePC/dev/cognify/index.html#L269-L275)): `pages.js` adds "JAMB exams" to `.primary-nav` (desktop sidebar) only, not `.mobile-bottom-nav`.
8. **Apple OAuth cookie always forces `Secure`** ([auth-extras.mjs#L164](file:///C:/Users/HomePC/dev/cognify/auth-extras.mjs#L164)): Unlike `sessionCookie()` in `server.mjs`, `appleCookie()` hardcodes `; Secure` even in local HTTP dev.

#### 🟡 Duplication, Placeholder Logic & Messiness

9. **Billing pages lack Dark Mode & conflict on Theme Persistence**:
   - `billing.css` and `billing.js` have zero `:root[data-theme="dark"]` support, so switching to dark mode in Settings leaves `/pricing`, `/subscription`, `/admin`, and `#schoolWorkspace` bright light.
   - `app.js` saves `{ mode, palette, customColor }` per user (`cognify-theme:<userId>`), while `pages.js` runs a second persistence loop (`cognifyThemeMode`) with a 6-second `MutationObserver` fighting changes on `<html data-theme>`.
10. **Two competing navigation & data layers in `index.html`**:
    - `app.js` uses smooth-scroll `navigate()` and `openModal("quizModal")`; `pages.js` overrides `[data-nav]` in capture phase with hash-based page switching and dynamically injects HTML strings.
    - Both `app.js` and `pages.js` call `fetch("/api/auth/providers")` independently on startup.
    - JAMB exams (`pages.js`) runs on generated placeholder questions (`getQuestions()`), saves history only in `localStorage` (`cognifyExamHistory`), and uses slightly different subject names than `app.js`/`server.mjs` (e.g., `"Literature in English"` vs `"Literature"`, `"Computer Studies"` vs `"Computer Science"`).
11. **Hardcoded / mock UI elements**:
    - `weekFilter` ("This week" / "Last week") in `app.js` toggles between two hardcoded minute arrays instead of reading `learningProgress.dailyTaskMinutes`.
    - `index.html` ships with placeholder metrics ("Amara", "7 day streak", "4h 20m", "12 / 16") visible before hydration.
12. **Monolithic JS/CSS files & dead backups**:
    - `server.mjs` (2,277 lines), `app.js` (2,435 lines), `billing.js` (1,647 lines), and `billing.css` (2,699 lines) mix all concerns together.
    - `school-dashboard.css` (916 lines, orphaned, itself containing two pasted versions of the same styles) is duplicated twice inside `billing.css` (lines 1015–1582 and 1970–2699).
    - Dead files in root/scripts: `billing-original.css`, `server.backup.mjs`, `backups/`, `scripts/smoke-test.backup.mjs`, `scripts/smoke-test.mjs.backup-20261129-231814`.
13. **Schema & validation split**:
    - `auth-extras.mjs` alters `users` and creates `phone_otps` outside `database.mjs`.
    - Subject lists, flashcard constraints, and email/date validators are duplicated across `server.mjs` and `app.js`.
    - `env.mjs` parses `.env` manually instead of using `dotenv`, and in-memory rate-limit `Map`s in `server.mjs` never prune expired entries.

---

## STEP 2: Proposed Migration Plan

### Target Architecture

```text
cognify/
├── api/                          # Fastify + TypeScript backend
│   ├── src/
│   │   ├── server.ts             # Fastify app, cookies, helmet/CORS, rate limit, static SPA fallback
│   │   ├── config.ts             # dotenv + Zod/startup config validation
│   │   ├── database.ts           # Unified SQLite schema (including phone_otps) + migrations + settings
│   │   ├── plugins/
│   │   │   ├── auth.ts           # Session + admin grant helpers & request decorators
│   │   │   └── csrf.ts           # Same-origin / Sec-Fetch-Site protection
│   │   ├── routes/
│   │   │   ├── health.ts         # /healthz
│   │   │   ├── auth.ts           # /api/auth/* (signup, login, logout, verify, reset, temp password)
│   │   │   ├── auth-google.ts    # /auth/google/*
│   │   │   ├── auth-apple.ts     # /auth/apple/*
│   │   │   ├── auth-phone.ts     # /api/auth/phone/*
│   │   │   ├── profile.ts        # /api/profile
│   │   │   ├── tutor.ts          # /api/tutor, /api/status
│   │   │   ├── practice.ts       # /api/quiz/questions
│   │   │   ├── flashcards.ts     # /api/flashcards, /api/flashcards/generate
│   │   │   ├── study.ts          # /api/study/workspace
│   │   │   ├── billing.ts        # /api/billing/*
│   │   │   ├── schools.ts        # /api/schools/*
│   │   │   ├── admin.ts          # /api/admin/*
│   │   │   └── webhooks.ts       # /api/paystack/webhook (raw body preserved for HMAC-SHA512)
│   │   ├── services/
│   │   │   ├── email.ts          # Resend adapter
│   │   │   ├── payment.ts        # Paystack adapter
│   │   │   ├── ai.ts             # Groq adapter
│   │   │   └── sms.ts            # Termii / console SMS adapter
│   │   └── lib/
│   │       ├── usage.ts          # Quota reservation, release, school activity recording
│   │       └── validation.ts     # Shared subjects, emails, dates, flashcards, study state
│   ├── package.json
│   └── tsconfig.json
│
├── web/                          # React + Vite + TypeScript frontend
│   ├── public/                   # favicon.svg, cognify-intro.mp4
│   ├── src/
│   │   ├── main.tsx              # Entry point (React Router)
│   │   ├── App.tsx               # App routes + global providers (Auth, Theme)
│   │   ├── api/
│   │   │   └── client.ts         # Single typed fetch wrapper for all routes
│   │   ├── data/
│   │   │   ├── subjects.ts       # Canonical subject groups & JAMB subject mappings
│   │   │   ├── topics.ts         # Curriculum topic lists (extracted from pages.js)
│   │   │   └── samples.ts        # Sample lessons, offline quiz questions, preview explanations
│   │   ├── context/
│   │   │   ├── AuthContext.tsx   # User session, providers, billing sync, mustChangePassword gate
│   │   │   └── ThemeContext.tsx  # Unified light/dark/custom + palette persistence across ALL pages
│   │   ├── hooks/
│   │   │   ├── useStudyWorkspace.ts # Tasks, streaks, progress sync (debounced)
│   │   │   └── useFlashcards.ts     # Flashcards CRUD + server sync + spaced repetition
│   │   ├── layouts/
│   │   │   ├── StudyLayout.tsx   # Sidebar + Topbar + Mobile bottom nav + Tutor drawer
│   │   │   └── BillingLayout.tsx # Shared header/footer with consistent ThemeContext styling
│   │   ├── pages/
│   │   │   ├── Overview.tsx
│   │   │   ├── Subjects.tsx      # Subject cards + Topic picker + Sample lessons (no click conflicts!)
│   │   │   ├── Practice.tsx      # Practice landing + Mini Quiz modal
│   │   │   ├── JambExams.tsx     # JAMB timed mock exam simulator + review + history
│   │   │   ├── Planner.tsx       # Today's plan + weekly chart
│   │   │   ├── Flashcards.tsx    # Review player + AI generator + manual editor + deck list
│   │   │   ├── Settings.tsx      # Tabbed Preferences + Appearance
│   │   │   ├── Pricing.tsx
│   │   │   ├── Subscription.tsx
│   │   │   ├── PaymentResult.tsx
│   │   │   ├── SchoolDashboard.tsx
│   │   │   └── Admin.tsx
│   │   ├── components/
│   │   │   ├── IntroSplash.tsx
│   │   │   ├── AuthModal.tsx     # Login, Signup, Email Verify, Reset, Google/Apple/Phone
│   │   │   ├── ForcePasswordModal.tsx # Fixes missing mustChangePassword flow for school students
│   │   │   ├── TutorDrawer.tsx   # AI chat + Markdown/Math/Table renderer
│   │   │   ├── UsageCard.tsx     # Properly supports free, premium, AND premium_plus!
│   │   │   └── ...
│   │   └── styles/
│   │       ├── tokens.css        # Shared CSS variables (colors, blur, radius, shadows)
│   │       ├── themes.css        # Light + Dark + Accent palette overrides (applied to ALL pages)
│   │       └── global.css        # Reset & reusable glassmorphism utility classes
│   ├── index.html
│   ├── vite.config.ts            # Proxies /api/*, /auth/*, and /healthz to Fastify
│   ├── package.json
│   └── tsconfig.json
│
├── data/                         # SQLite DB & backups (unchanged)
├── scripts/                      # Smoke test & backup scripts (kept & updated for api/)
├── .env                          # Shared server secrets (unchanged)
└── [old root files kept untouched until each phase is verified]
```

### Bugs Fixed Automatically During Migration

- Fix `createSchoolWorkspace` null-check order (`401` before checking `accountType`).
- Unify `paystack_premium_plus_plan_code` setting key so `.env` overrides work.
- Add **`ForcePasswordModal.tsx`** so school students with `mustChangePassword` can set their own password smoothly on login.
- Fix `UsageCard` / billing UI to recognize **`premium_plus`** cleanly (`Unlimited AI access · School plan`).
- Fix `schoolStudents` `activeDays` count (`Array.isArray(progress.activeDays) ? progress.activeDays.length : 0`), align table headers with columns, and format `school_activity` details nicely instead of `[object Object]`.
- Ensure subject cards let users open both curriculum topics *and* sample lessons/AI tutor without click interception.
- Add **JAMB Exams** to mobile navigation, unify theme persistence across all pages (including dark mode for Pricing, Billing, School Portal, and Admin), and make `Last week` in the chart read real data from `dailyTaskMinutes`.

---

### Migration Order (One Page / Step at a Time)

```mermaid
flowchart LR
    P1["1. Scaffold"] --> P2["2. Auth + Shell"]
    P2 --> P3["3. Overview"]
    P3 --> P4["4. Settings"]
    P4 --> P5["5. AI Tutor"]
    P5 --> P6["6. Practice + Quiz"]
    P6 --> P7["7. JAMB Exams"]
    P7 --> P8["8. Flashcards"]
    P8 --> P9["9. Study Planner"]
    P9 --> P10["10. Subjects + Topics"]
    P10 --> P11["11. Pricing + Billing"]
    P11 --> P12["12. School Portal"]
    P12 --> P13["13. Admin Panel"]
    P13 --> P14["14. Verify + Cleanup"]
```

| Phase | Scope | Why this order |
|---|---|---|
| **1. Scaffold** | Create `api/` (Fastify + TS) and `web/` (Vite + React + TS), design tokens (`tokens.css`, `themes.css`), Vite proxy for `/api/*`, `/auth/*`, `/healthz`. Old files stay untouched. | Foundation — lets us verify the API + React bridge immediately. |
| **2. Auth + Layout** | Fastify auth routes (email, Google, Apple, Phone OTP, sessions, temp password) + `StudyLayout`, `AuthModal`, `ForcePasswordModal`, `IntroSplash`. | Almost every page requires a logged-in user and app shell. |
| **3. Overview** | Dashboard greeting, stats, weekly chart preview, plan usage card (supporting `free`, `premium`, `premium_plus`). | Simplest authenticated view — validates data display. |
| **4. Settings** | Preferences tab (name, tutor style, subjects) + Appearance tab (Light/Dark/Custom + color palettes). | Self-contained; verifies theme tokens work globally. |
| **5. AI Tutor** | `/api/tutor` + `/api/status` in Fastify; `TutorDrawer` + Markdown/Equation/Table renderer + offline fallback. | Self-contained drawer used by Overview and Subjects. |
| **6. Practice + Mini Quiz** | `/api/quiz/questions` in Fastify; Practice landing page + 5-question Quiz modal + score tracking. | Tests Groq JSON schema + usage quota reservation. |
| **7. JAMB Exams** | Local JAMB question-bank layer (fixed schema: `subject`, `topic`, `question`, `options`, `answer`, `explanation`; seeded with sample questions; extensible for ALOC/SdashAPI import and optional labelled Groq generation) + `JambExams` simulator (subject presets, timer, palette, flagging, results/400, review). | Clean, state-heavy page with a pluggable question bank. |
| **8. Flashcards** | `/api/flashcards` + `/api/flashcards/generate` in Fastify; spaced-repetition player, AI card generator, deck CRUD. | Moderate complexity; validates DB sync + AI generation. |
| **9. Study Planner** | `/api/study/workspace` in Fastify; daily tasks, custom goals, real weekly minutes chart, streak calculation. | Connects tasks, quiz stats, and streaks together. |
| **10. Subjects + Topics** | Subject cards grid, curriculum topic picker (`topics.ts`), sample lessons modal, and "Ask AI tutor" handoff. | Wires Subjects smoothly to `TutorDrawer` without click conflicts. |
| **11. Pricing + Billing** | `/api/billing/*` + `/api/paystack/webhook` (with Fastify raw-body plugin); `Pricing`, `Subscription`, and `PaymentResult` polling pages — now with Dark Mode! | Validates live/test Paystack integration and webhooks. |
| **12. School Portal** | `/api/schools/*` in Fastify (fixing auth order, `activeDays`, plan setting key); `SchoolDashboard` with aligned columns & clean activity feed. | Builds on billing + student accounts. |
| **13. Admin Panel** | `/api/admin/*` in Fastify + `Admin` page (unlock gate, settings, users table, subscriptions, payments). | Privileged admin-only tooling. |
| **14. Verify & Cleanup** | Update `scripts/smoke-test.mjs` & `Dockerfile` for `api/` + `web/dist`, confirm every feature works end-to-end, then remove old root files only with your approval. | Safe cutover with zero downtime during migration. |

---

### Design Tokens for Glassmorphism (`web/src/styles/tokens.css`)

Using shared CSS custom properties lets every React component (both Study App and Billing/School/Admin) automatically share the same glass surfaces, blur levels, border radii, and light/dark palettes:

```css
:root {
  /* Palette (dynamic accent updated by ThemeContext) */
  --accent: #6758dd;
  --accent-strong: color-mix(in srgb, var(--accent) 82%, #17172b);
  --accent-soft: color-mix(in srgb, var(--accent) 12%, white);

  /* Light Glass Surfaces */
  --bg-page: #eef1fb;
  --bg-glass: rgba(255, 255, 255, 0.66);
  --bg-glass-strong: rgba(255, 255, 255, 0.82);
  --bg-input: rgba(255, 255, 255, 0.78);
  --border-glass: rgba(255, 255, 255, 0.85);
  --text-primary: #25263d;
  --text-secondary: #777c98;

  /* Blur & Geometry */
  --blur-sm: blur(12px) saturate(140%);
  --blur-md: blur(20px) saturate(150%);
  --blur-lg: blur(30px) saturate(165%);
  --radius-sm: 9px;
  --radius-md: 14px;
  --radius-lg: 20px;
  --radius-full: 9999px;
  --shadow-glass: 0 12px 32px rgba(54, 57, 100, 0.08), inset 0 1px rgba(255, 255, 255, 0.8);
}

:root[data-theme="dark"] {
  --accent-strong: color-mix(in srgb, var(--accent) 82%, white);
  --accent-soft: color-mix(in srgb, var(--accent) 24%, #202236);

  /* Dark Glass Surfaces */
  --bg-page: #151722;
  --bg-glass: rgba(29, 31, 46, 0.76);
  --bg-glass-strong: rgba(34, 36, 54, 0.88);
  --bg-input: #222436;
  --border-glass: rgba(255, 255, 255, 0.11);
  --text-primary: #f1f0f8;
  --text-secondary: #b1b3c7;
  --shadow-glass: 0 12px 32px rgba(0, 0, 0, 0.25), inset 0 1px rgba(255, 255, 255, 0.06);
}
```

### Rules Confirmed

- **Zero project files edited or deleted** — all original code remains untouched.
- **No packages installed or build commands run yet.**
- **API keys remain server-side only** — Vite proxies `/api/*`, `/auth/*`, and `/healthz` to Fastify during development; Fastify serves the compiled `web/dist` bundle in production.
- **Old files remain active** until each corresponding React page is tested and approved.

---

> [!IMPORTANT]
> **Ready when you are:** Let me know if you want to adjust any part of this updated plan or approve starting **Phase 1 (Scaffold)** — I will ask for confirmation before running `npm` installs or creating the `web/` and `api/` folders.
