import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { createHmac, createSign, generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tempDir = await mkdtemp(path.join(os.tmpdir(), "cognify-smoke-"));
const dbPath = path.join(tempDir, "smoke.sqlite");
const capturePath = path.join(tempDir, "provider-capture.json");
const smokeSecret = "sk_live_cognify_smoke_mock_only_do_not_use_for_payments";
const smokeWebhookSecret = "whsec_live_cognify_smoke_mock_only";
const smokeGoogleKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const smokeGoogleJwk = smokeGoogleKeys.publicKey.export({ format: "jwk" });
smokeGoogleJwk.kid = "cognify-smoke-key";
smokeGoogleJwk.alg = "RS256";
smokeGoogleJwk.use = "sig";
const smokeGoogleJwkBase64 = Buffer.from(JSON.stringify(smokeGoogleJwk)).toString("base64");
const smokeGooglePrivateKeyBase64 = Buffer.from(smokeGoogleKeys.privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64");
const keepServer = process.argv.includes("--keep-server");
let serverProcess;
let stdout = "";
let stderr = "";

async function unusedPort() {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function cookiePair(response, name) {
  const headers = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie") || ""];
  return (headers.find((item) => item.startsWith(name + "=")) || "").split(";", 1)[0];
}

function tokenFromMail(message, param) {
  const match = message?.text?.match(new RegExp("[?#]" + param + "=([a-f0-9]{64})", "i"));
  assert(match, "Mock email did not contain a " + param + " link.");
  return match[1];
}

async function readCapture() {
  try { return JSON.parse(await readFile(capturePath, "utf8")); }
  catch { return { emails: [], nonce: "" }; }
}

async function call(origin, route, { method = "GET", cookie = "", body, headers = {}, redirect } = {}) {
  const requestHeaders = {
    Origin: origin.replace(/^http:/, "https:"),
    "X-Forwarded-Proto": "https",
    ...headers,
  };
  if (cookie) requestHeaders.Cookie = cookie;
  const options = { method, headers: requestHeaders, signal: AbortSignal.timeout(10_000), ...(redirect ? { redirect } : {}) };
  if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(origin + route, options);
  const text = await response.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {}
  return { response, json, text };
}

function signedGoogleIdToken(nonce) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: smokeGoogleJwk.kid })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: "https://accounts.google.com",
    aud: "smoke-google-client",
    sub: "cognify-smoke-google-user",
    email: "google-smoke@example.com",
    email_verified: true,
    name: "Google Smoke Student",
    nonce,
    iat: now,
    exp: now + 600,
  })).toString("base64url");
  const message = header + "." + claims;
  const signer = createSign("RSA-SHA256");
  signer.update(message);
  return message + "." + signer.sign(smokeGoogleKeys.privateKey).toString("base64url");
}

async function waitForHealth(origin, candidate = serverProcess) {
  const end = Date.now() + 12_000;
  let lastResult = "no response";
  while (Date.now() < end) {
    if (candidate.exitCode !== null) throw new Error("API exited during startup.");
    try {
      const response = await fetch(origin + "/healthz", { signal: AbortSignal.timeout(500) });
      lastResult = "HTTP " + response.status + ": " + await response.text();
      if (response.status === 200) return;
    } catch (error) {
      lastResult = error.name + ": " + error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("API did not become healthy within 12 seconds (" + lastResult + ").");
}

async function signupAndVerify(origin, email, name, signupDetails = {}) {
  const signup = await call(origin, "/api/auth/signup", {
    method: "POST",
    body: { email, name, password: "smoke-password-123", level: "simple", ...signupDetails },
  });
  assert(signup.response.status === 201 && signup.json.verificationEmailStatus === "sent", "Signup did not queue a verification email.");
  const capture = await readCapture();
  const token = tokenFromMail(capture.emails.at(-1), "verifyEmail");
  const verification = await call(origin, "/api/auth/verify-email", { method: "POST", body: { token } });
  assert(verification.response.status === 200 && verification.json.verified, "Email verification failed.");
}

async function developmentAuthLinkSmoke() {
  const port = await unusedPort();
  const origin = "http://127.0.0.1:" + port;
  const email = "smoke-dev-links@example.com";
  const child = spawn(process.execPath, ["dist/server.js"], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH || "",
      SystemRoot: process.env.SystemRoot || "",
      WINDIR: process.env.WINDIR || "",
      TEMP: process.env.TEMP || os.tmpdir(),
      TMP: process.env.TMP || os.tmpdir(),
      NODE_ENV: "development",
      NODE_OPTIONS: "--import=./scripts/provider-mocks.mjs",
      COGNIFY_SKIP_DOTENV: "true",
      API_PORT: String(port),
      PORT: String(port),
      API_HOST: "127.0.0.1",
      HOST: "127.0.0.1",
      APP_URL: origin,
      DATABASE_PATH: path.join(tempDir, "dev-auth-links.sqlite"),
      SKIP_LEGACY_ACCOUNT_IMPORT: "true",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "smoke-local-resend-key",
      EMAIL_FROM: "Cognify <hello@cognify.invalid>",
      SMOKE_CAPTURE_PATH: capturePath,
      SMOKE_RESEND_FAIL: "true",
      DEV_LOG_AUTH_LINKS: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let errors = "";
  child.stdout.on("data", (chunk) => { output = (output + chunk.toString()).slice(-8_000); });
  child.stderr.on("data", (chunk) => { errors = (errors + chunk.toString()).slice(-8_000); });

  try {
    await waitForHealth(origin, child);
    const signup = await call(origin, "/api/auth/signup", {
      method: "POST",
      body: { email, name: "Development Link Smoke", password: "smoke-password-123", level: "simple" },
    });
    assert(signup.response.status === 201 && signup.json.verificationEmailStatus === "failed", "Development signup did not retain terminal verification logging after mocked delivery failed.");
    const verificationLine = output.split(/\r?\n/).find((line) => line.includes("[dev] Email verification link for " + email + ": "));
    const verificationToken = verificationLine?.match(/#verifyEmail=([a-f0-9]{64})/i)?.[1];
    assert(verificationToken, "Development API terminal did not contain a usable verification link.");
    const verified = await call(origin, "/api/auth/verify-email", { method: "POST", body: { token: verificationToken } });
    assert(verified.response.status === 200 && verified.json.verified, "Development terminal verification link did not work.");

    const resetRequest = await call(origin, "/api/auth/request-password-reset", { method: "POST", body: { email } });
    assert(resetRequest.response.status === 200, "Development password reset did not accept terminal-link mode.");
    const resetLine = output.split(/\r?\n/).find((line) => line.includes("[dev] Password reset link for " + email + ": "));
    const resetToken = resetLine?.match(/#resetPassword=([a-f0-9]{64})/i)?.[1];
    assert(resetToken, "Development API terminal did not contain a password-reset link.");
    const reset = await call(origin, "/api/auth/reset-password", {
      method: "POST", body: { token: resetToken, password: "smoke-password-reset-123" },
    });
    const loginAfterReset = await call(origin, "/api/auth/login", {
      method: "POST", body: { email, password: "smoke-password-reset-123" },
    });
    assert(reset.response.status === 200 && reset.json.reset && loginAfterReset.response.status === 200,
      "Development terminal password-reset link did not complete the reset flow.");
    console.log("PASS development-only verification and password-reset links work after mocked Resend delivery failures.");
  } catch (error) {
    if (errors.trim()) console.error("Development API errors:\n" + errors.trim());
    throw error;
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([
        new Promise((resolve) => child.once("exit", resolve)),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    }
  }
}

async function login(origin, email, password) {
  const result = await call(origin, "/api/auth/login", { method: "POST", body: { email, password } });
  assert(result.response.status === 200 && result.json.profile, "Login failed for " + email + ".");
  const cookie = cookiePair(result.response, "cognify_session");
  assert(cookie && result.response.headers.get("set-cookie")?.includes("Secure"), "Login did not set a Secure session cookie.");
  return { cookie, profile: result.json.profile };
}

async function signedWebhook(origin, payload) {
  const raw = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha512", smokeWebhookSecret).update(timestamp + ".").update(raw).digest("hex");
  return fetch(origin + "/api/paystack/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Paystack-Signature": "t=" + timestamp + ",v1=whk_cognify_smoke:" + signature },
    body: raw,
  });
}

function localDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function run() {
  const port = keepServer ? 3000 : await unusedPort();
  const origin = "http://127.0.0.1:" + port;
  let capture;
  const productionEnv = {
    PATH: process.env.PATH || "",
    SystemRoot: process.env.SystemRoot || "",
    WINDIR: process.env.WINDIR || "",
    TEMP: process.env.TEMP || os.tmpdir(),
    TMP: process.env.TMP || os.tmpdir(),
    NODE_ENV: "production",
    NODE_OPTIONS: "--import=./scripts/provider-mocks.mjs",
    PORT: String(port),
    HOST: "0.0.0.0",
    TRUST_PROXY: "true",
    COOKIE_SECURE: "true",
    APP_URL: "https://127.0.0.1:" + port,
    PUBLIC_APP_URL: "",
    DATABASE_PATH: dbPath,
    GOOGLE_CLIENT_ID: "smoke-google-client",
    GOOGLE_CLIENT_SECRET: "smoke-google-secret",
    SMOKE_GOOGLE_JWK_B64: smokeGoogleJwkBase64,
    SMOKE_GOOGLE_PRIVATE_KEY_B64: smokeGooglePrivateKeyBase64,
    GROQ_API_KEY: "smoke-groq-key",
    GROQ_MODEL: "smoke-model",
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "smoke-resend-key",
    EMAIL_FROM: "Cognify <hello@cognify.invalid>",
    DEV_LOG_AUTH_LINKS: "true",
    PAYMENT_PROVIDER: "paystack",
    PAYSTACK_MODE: "live",
    PAYSTACK_SECRET_KEY: smokeSecret,
    PAYSTACK_WEBHOOK_SECRET: smokeWebhookSecret,
    PAYSTACK_PLAN_CODE: "",
    PAYSTACK_PREMIUM_PLUS_PLAN_CODE: "",
    ADMIN_EMAIL: " Smoke-Admin@Example.com ",
    ADMIN_ACCESS_KEY: "cognify-smoke-admin-key-0123456789abcdef",
    FREE_USAGE_LIMIT: "15",
    PREMIUM_PRICE_NGN: "3200",
    ALLOW_PRODUCTION_TEST_EMAIL: "false",
    SKIP_LEGACY_ACCOUNT_IMPORT: "true",
    SMOKE_CAPTURE_PATH: capturePath,
  };
  await writeFile(capturePath, JSON.stringify({ emails: [], nonce: "" }));

  const guardedDatabasePath = path.join(tempDir, "must-not-open.sqlite");
  const invalidProduction = spawnSync(process.execPath, ["dist/server.js"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 8_000,
    env: {
      ...productionEnv,
      NODE_OPTIONS: "",
      APP_URL: "http://localhost:" + port,
      COOKIE_SECURE: "false",
      EMAIL_FROM: "invalid-sender",
      ADMIN_ACCESS_KEY: "short",
      DATABASE_PATH: guardedDatabasePath,
    },
  });
  assert(invalidProduction.status !== 0
    && (invalidProduction.stdout + invalidProduction.stderr).includes("Cognify API startup configuration is invalid")
    && !existsSync(guardedDatabasePath), "Invalid production config was not rejected before SQLite opened.");
  console.log("PASS production config validation fails before opening SQLite.");

  const testPaymentPort = await unusedPort();
  const testPaymentOrigin = "http://127.0.0.1:" + testPaymentPort;
  const testPaymentServer = spawn(process.execPath, ["dist/server.js"], {
    cwd: ROOT,
    env: {
      ...productionEnv,
      PORT: String(testPaymentPort),
      HOST: "0.0.0.0",
      APP_URL: "https://127.0.0.1:" + testPaymentPort,
      DATABASE_PATH: path.join(tempDir, "test-payments-disabled.sqlite"),
      PAYSTACK_MODE: "test",
      PAYSTACK_SECRET_KEY: smokeSecret.replace("sk_live_", "sk_test_"),
      PAYSTACK_WEBHOOK_SECRET: "",
    },
    stdio: "ignore",
  });
  try {
    await waitForHealth(testPaymentOrigin, testPaymentServer);
    const testPaymentPricingResponse = await fetch(testPaymentOrigin + "/api/billing/pricing");
    const testPaymentPricing = await testPaymentPricingResponse.json();
    assert(testPaymentPricingResponse.ok && testPaymentPricing.paymentConfigured === false,
      "Production exposed Paystack checkout with test credentials.");
    console.log("PASS production keeps the API online and disables test-mode Paystack.");
  } finally {
    if (testPaymentServer.exitCode === null) {
      await new Promise((resolve) => {
        testPaymentServer.once("close", resolve);
        testPaymentServer.kill("SIGTERM");
      });
    }
  }

  await developmentAuthLinkSmoke();

  serverProcess = spawn(process.execPath, ["dist/server.js"], {
    cwd: ROOT,
    env: productionEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.on("data", (chunk) => { stdout = (stdout + chunk.toString()).slice(-8_000); });
  serverProcess.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-8_000); });
  await waitForHealth(origin);
  console.log("PASS production Fastify /healthz queries the isolated SQLite database.");

  const home = await fetch(origin + "/", { headers: { Accept: "text/html" } });
  const html = await home.text();
  assert(home.status === 200 && html.includes("Cognify — Learning Space"), "Production root did not serve the React app shell.");
  const script = html.match(/src="([^"]+\.js)"/i)?.[1];
  const stylesheet = html.match(/href="([^"]+\.css)"/i)?.[1];
  assert(script && stylesheet, "Production app shell did not reference its built assets.");
  const [scriptResponse, styleResponse, faviconResponse] = await Promise.all([
    fetch(origin + script),
    fetch(origin + stylesheet),
    fetch(origin + "/favicon.svg"),
  ]);
  assert(scriptResponse.status === 200 && scriptResponse.headers.get("content-type")?.includes("javascript"), "Fastify did not serve the built JavaScript asset.");
  assert(styleResponse.status === 200 && styleResponse.headers.get("content-type")?.includes("text/css"), "Fastify did not serve the built stylesheet.");
  assert(faviconResponse.status === 200 && faviconResponse.headers.get("content-type")?.includes("image/svg+xml"), "Fastify did not serve the app favicon.");
  for (const route of ["/", "/settings", "/practice", "/exams", "/flashcards", "/planner", "/subjects", "/pricing", "/subscription", "/payment/success", "/school", "/admin"]) {
    const response = await fetch(origin + route, { headers: { Accept: "text/html" } });
    assert(response.status === 200 && (await response.text()).includes("Cognify — Learning Space"), "SPA fallback failed for " + route + ".");
  }
  const missingApi = await fetch(origin + "/api/does-not-exist", { headers: { Accept: "text/html" } });
  assert(missingApi.status === 404 && (await missingApi.text()).includes("Not found"), "Unknown API requests were incorrectly sent to the SPA.");
  console.log("PASS web/dist assets, favicon, SPA route fallback, and API 404 behavior.");

  const providers = await call(origin, "/api/auth/providers");
  const emptySession = await call(origin, "/api/auth/session");
  const pricing = await call(origin, "/api/billing/pricing");
  assert(providers.json.google && !providers.json.apple && emptySession.json.profile === null, "Production sign-in providers or anonymous session response was incorrect.");
  assert(pricing.response.status === 200 && pricing.json.freeUsageLimit === 15
    && pricing.json.premiumPriceNgn === 3200 && Array.isArray(pricing.json.freeFeatures), "Pricing API did not return configured plan details.");

  const oauthStart = await call(origin, "/auth/google/start", { redirect: "manual" });
  const oauthCookie = cookiePair(oauthStart.response, "cognify_google_oauth");
  const oauthLocation = new URL(oauthStart.response.headers.get("location"));
  const oauthPayload = JSON.parse(Buffer.from(oauthCookie.slice(oauthCookie.indexOf("=") + 1), "base64url").toString("utf8"));
  const oauthCapture = await readCapture();
  oauthCapture.nonce = oauthPayload.nonce;
  await writeFile(capturePath, JSON.stringify(oauthCapture));
  const oauthCallback = await call(origin, `/auth/google/callback?code=smoke-code&state=${encodeURIComponent(oauthLocation.searchParams.get("state"))}`, {
    cookie: oauthCookie,
    redirect: "manual",
  });
  const legacyGoogleSession = cookiePair(oauthCallback.response, "cognify_session");
  const legacyGoogleProfile = await call(origin, "/api/auth/session", { cookie: legacyGoogleSession });
  assert(oauthStart.response.status === 303 && oauthStart.response.headers.get("location")?.startsWith("https://accounts.google.com/")
    && oauthCallback.response.status === 303 && oauthCallback.response.headers.get("location") === "/"
    && legacyGoogleSession && legacyGoogleProfile.json.profile?.email === "google-smoke@example.com",
  "Existing Google OAuth code redirect or session flow changed.");
  console.log("PASS existing Google OAuth code redirect, account creation, and session flow.");

  const gisConfig = await call(origin, "/api/auth/google/gis-config");
  const gisCookie = cookiePair(gisConfig.response, "cognify_google_gis");
  const gisCredential = signedGoogleIdToken(gisConfig.json.nonce);
  const gisCallback = await call(origin, "/api/auth/google/gis-callback", {
    method: "POST",
    cookie: gisCookie,
    body: { credential: gisCredential, nonce: gisConfig.json.nonce },
  });
  const gisSession = cookiePair(gisCallback.response, "cognify_session");
  const gisProfile = await call(origin, "/api/auth/session", { cookie: gisSession });
  const gisReplay = await call(origin, "/api/auth/google/gis-callback", {
    method: "POST",
    cookie: gisCookie,
    body: { credential: gisCredential, nonce: gisConfig.json.nonce },
  });
  assert(gisConfig.response.ok && gisCookie && gisCallback.response.status === 200
    && gisCallback.json.redirect === "/" && gisSession
    && gisProfile.json.profile?.email === "google-smoke@example.com"
    && gisReplay.response.status === 401,
  "GIS credential verification, session creation, redirect target, or one-time nonce protection failed.");
  console.log("PASS GIS button credential verification, existing account/session handling, redirect, and nonce replay rejection.");

  await signupAndVerify(origin, "smoke-admin@example.com", "Smoke Admin");
  const admin = await login(origin, "smoke-admin@example.com", "smoke-password-123");
  assert(admin.profile.accountCategory === "individual" && admin.profile.billing.isAdmin,
    "Personal registration or trimmed/case-normalized configured admin email was not recognized.");
  const nonAdmin = await call(origin, "/api/admin/overview", { cookie: admin.cookie });
  assert(nonAdmin.response.status === 403, "Configured admin account accessed protected data before unlocking.");
  await signupAndVerify(origin, "smoke-business@example.com", "Smoke Business Lead", {
    accountCategory: "business",
    organization: {
      organizationName: "Smoke Learning Group",
      organizationEmail: "smoke-business@example.com",
      organizationType: "Training provider",
      location: "Lagos",
      website: "https://example.org",
      contactPhone: "+234 801 234 5678",
      sizeCount: 25,
      intendedLearners: 50,
    },
  });
  const business = await login(origin, "smoke-business@example.com", "smoke-password-123");
  assert(business.profile.accountCategory === "business" && business.profile.accountType === "individual"
    && business.profile.organization?.name === "Smoke Learning Group"
    && business.profile.organization?.intendedLearners === 50,
  "Business registration did not preserve its account category and organization profile.");
  const mismatchCheckout = await call(origin, "/api/billing/checkout", {
    method: "POST", cookie: business.cookie, body: {},
  });
  capture = await readCapture();
  capture.amountMismatchReferences = [mismatchCheckout.json.reference];
  await writeFile(capturePath, JSON.stringify(capture));
  const mismatchStatus = await call(origin, "/api/billing/checkout-status?reference=" + encodeURIComponent(mismatchCheckout.json.reference), {
    cookie: business.cookie,
  });
  assert(mismatchCheckout.response.status === 200 && mismatchStatus.json.status === "review_required"
    && mismatchStatus.json.billing?.plan === "free", "An amount-mismatched transaction granted Premium.");
  const failedCheckout = await call(origin, "/api/billing/checkout", {
    method: "POST", cookie: business.cookie, body: {},
  });
  capture = await readCapture();
  capture.failedReferences = [failedCheckout.json.reference];
  await writeFile(capturePath, JSON.stringify(capture));
  const failedStatus = await call(origin, "/api/billing/checkout-status?reference=" + encodeURIComponent(failedCheckout.json.reference), {
    cookie: business.cookie,
  });
  assert(failedCheckout.response.status === 200 && failedStatus.json.status === "failed"
    && failedStatus.json.billing?.plan === "free", "A failed transaction granted Premium.");
  console.log("PASS business checkout rejects failed and amount-mismatched transactions.");
  await signupAndVerify(origin, "smoke-reset@example.com", "Smoke Reset");
  const resetAccount = await login(origin, "smoke-reset@example.com", "smoke-password-123");
  assert(!resetAccount.profile.billing.isAdmin, "A non-admin personal account was granted admin status.");
  const wrongEmailUnlock = await call(origin, "/api/admin/unlock", {
    method: "POST", cookie: resetAccount.cookie, body: { key: productionEnv.ADMIN_ACCESS_KEY },
  });
  assert(wrongEmailUnlock.response.status === 403, "A non-admin email unlocked the admin panel with the correct key.");
  const resetRequest = await call(origin, "/api/auth/request-password-reset", {
    method: "POST", body: { email: "smoke-reset@example.com" },
  });
  const resetCapture = await readCapture();
  const resetToken = tokenFromMail(resetCapture.emails.at(-1), "resetPassword");
  const resetResult = await call(origin, "/api/auth/reset-password", {
    method: "POST", body: { token: resetToken, password: "smoke-reset-password-123" },
  });
  assert(resetRequest.response.status === 200 && resetResult.response.status === 200 && resetResult.json.reset,
    "Production mocked password-reset delivery or token use failed.");
  const resetLogin = await call(origin, "/api/auth/login", {
    method: "POST", body: { email: "smoke-reset@example.com", password: "smoke-reset-password-123" },
  });
  assert(resetLogin.response.status === 200, "Password reset did not update the account password.");
  assert(!stdout.includes("[dev] Email verification link") && !stdout.includes("[dev] Password reset link"),
    "Production emitted a development auth link despite DEV_LOG_AUTH_LINKS=true.");
  console.log("PASS production ignores DEV_LOG_AUTH_LINKS and mock email password reset works.");
  const profile = await call(origin, "/api/profile", {
    method: "POST", cookie: admin.cookie,
    body: { name: "Smoke Learner", level: "balanced", subjects: ["Mathematics", "Biology"] },
  });
  assert(profile.response.status === 200 && profile.json.profile?.name === "Smoke Learner", "Profile settings did not save.");

  const today = localDateKey();
  const workspace = await call(origin, "/api/study/workspace", {
    method: "PUT", cookie: admin.cookie,
    body: {
      customTasks: [{ id: "personal-smoke", title: "Smoke study task", done: false, minutes: 5 }],
      done: { date: today, tasks: [] },
      progress: {
        activeDays: [today], dailyTaskMinutes: { [today]: { algebra: 15 } },
        quiz: { answered: 0, correct: 0, bySubject: {} }, completedLessons: [],
      },
    },
  });
  const study = await call(origin, "/api/study/workspace", { cookie: admin.cookie });
  const overview = await call(origin, "/api/overview", { cookie: admin.cookie });
  assert(workspace.response.status === 200 && study.json.customTasks?.length === 1, "Planner workspace did not save and load.");
  assert(overview.response.status === 200 && overview.json.stats.minutesThisWeek === 15, "Overview did not read real weekly study minutes.");

  const tutorStatus = await call(origin, "/api/status", { cookie: admin.cookie });
  const tutor = await call(origin, "/api/tutor", {
    method: "POST", cookie: admin.cookie,
    body: { message: "Explain fractions in one sentence.", subject: "Mathematics", history: [] },
  });
  const practice = await call(origin, "/api/quiz/questions?limit=2&category=Mathematics", { cookie: admin.cookie });
  const score = await call(origin, "/api/quiz/score", { method: "POST", cookie: admin.cookie, body: { subject: "Mathematics", correct: true } });
  assert(tutorStatus.json.configured && tutor.response.status === 200 && tutor.json.answer?.includes("Mock tutor answer"), "AI tutor did not use the mock provider.");
  assert(practice.response.status === 200 && practice.json.questions?.length === 2, "Practice question generation failed with the mock provider.");
  assert(score.response.status === 200 && score.json.quiz?.answered === 1, "Practice score was not recorded.");

  const generatedCards = await call(origin, "/api/flashcards/generate", {
    method: "POST", cookie: admin.cookie,
    body: { subject: "Mathematics", topic: "Fractions", count: 3 },
  });
  const deckSave = await call(origin, "/api/flashcards", {
    method: "PUT", cookie: admin.cookie,
    body: { cards: [{ id: "smoke-card", subject: "Mathematics", front: "What is 2 + 2?", back: "4", createdAt: Date.now(), dueDate: today, intervalDays: 0, reviewCount: 0 }] },
  });
  const deckLoad = await call(origin, "/api/flashcards", { cookie: admin.cookie });
  assert(generatedCards.response.status === 200 && generatedCards.json.cards?.length === 3, "AI flashcard generation failed with the mock provider.");
  assert(deckSave.response.status === 200 && deckLoad.json.cards?.[0]?.back === "4", "Flashcard deck did not save and load.");
  console.log("PASS login, profile, overview, settings data, AI tutor, practice, flashcards, and planner APIs.");

  const checkout = await call(origin, "/api/billing/checkout", { method: "POST", cookie: admin.cookie, body: {} });
  capture = await readCapture();
  assert(checkout.response.status === 200 && checkout.json.reference && capture.planCreated
    && capture.planCodeUsed === "PLN_SMOKE_TEST", "Paystack test checkout did not initialize a test plan.");
  const webhookPayload = { event: "charge.success", data: {
    reference: checkout.json.reference,
    subscription: { subscription_code: "SUB_SMOKE_TEST" },
    customer: { email: "smoke-admin@example.com" }, amount: 320_000, currency: "NGN",
  } };
  const webhook = await signedWebhook(origin, webhookPayload);
  assert(webhook.status === 200, "Valid signed Paystack webhook was not acknowledged.");
  const deadline = Date.now() + 5_000;
  let billing;
  while (Date.now() < deadline) {
    billing = await call(origin, "/api/billing/status", { cookie: admin.cookie });
    if (billing.json.billing?.plan === "premium") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(billing?.json.billing?.plan === "premium", "Verified test webhook did not grant Premium.");
  const duplicate = await signedWebhook(origin, webhookPayload);
  const invalidSignature = await fetch(origin + "/api/paystack/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-paystack-signature": "0".repeat(128) },
    body: JSON.stringify(webhookPayload),
  });
  assert(duplicate.status === 200 && invalidSignature.status === 401, "Webhook deduplication or signature validation failed.");
  console.log("PASS mocked Paystack live-mode checkout, signed webhook validation, and idempotent processing.");

  const deniedUnlock = await call(origin, "/api/admin/unlock", { method: "POST", cookie: admin.cookie, body: { key: "wrong-key" } });
  assert(deniedUnlock.response.status === 403, "Admin accepted an incorrect unlock key.");
  const unlocked = await call(origin, "/api/admin/unlock", {
    method: "POST", cookie: admin.cookie,
    body: { key: productionEnv.ADMIN_ACCESS_KEY },
  });
  const adminGrant = cookiePair(unlocked.response, "cognify_admin");
  const adminOverview = await call(origin, "/api/admin/overview", { cookie: admin.cookie + "; " + adminGrant });
  assert(unlocked.response.status === 200 && adminGrant && unlocked.response.headers.get("set-cookie")?.includes("HttpOnly")
    && adminOverview.response.status === 200, "Admin unlock and control-room access failed.");

  await signupAndVerify(origin, "smoke-school-admin@example.com", "Smoke School Admin", {
    accountCategory: "school",
    organization: {
      organizationName: "Cognify Smoke Academy",
      organizationEmail: "office@smoke-academy.example",
      organizationType: "Secondary",
      location: "Lagos",
      website: "",
      contactPhone: "+234 801 234 5678",
      sizeCount: 600,
      staffCount: 42,
      intendedLearners: 120,
    },
  });
  const schoolAdmin = await login(origin, "smoke-school-admin@example.com", "smoke-password-123");
  assert(schoolAdmin.profile.accountCategory === "school" && schoolAdmin.profile.accountType === "school_admin"
    && schoolAdmin.profile.organization?.name === "Cognify Smoke Academy"
    && schoolAdmin.profile.organization?.staffCount === 42,
  "School registration did not preserve the administrator relationship and school profile.");
  const unauthenticatedSchool = await call(origin, "/api/schools/workspace", { method: "POST", body: { schoolName: "No Session Academy" } });
  assert(unauthenticatedSchool.response.status === 401, "Unauthenticated school creation did not return 401.");
  const schoolCreate = await call(origin, "/api/schools/workspace", {
    method: "POST", cookie: schoolAdmin.cookie, body: { schoolName: "Cognify Smoke Academy" },
  });
  const schoolCheckout = await call(origin, "/api/schools/checkout", { method: "POST", cookie: schoolAdmin.cookie, body: {} });
  capture = await readCapture();
  assert(schoolCreate.response.status === 201 && schoolCreate.json.workspace?.status === "pending", "School workspace creation failed.");
  assert(schoolCheckout.response.status === 200 && schoolCheckout.json.reference && capture.planCodeUsed === "PLN_SCHOOL_CONFIGURED", "Premium Plus environment-configured test plan was not used.");
  const schoolWebhook = await signedWebhook(origin, { event: "charge.success", data: {
    reference: schoolCheckout.json.reference,
    subscription: { subscription_code: "SUB_SCHOOL_SMOKE", status: "active" },
    amount: 7_500_000, currency: "NGN",
  } });
  assert(schoolWebhook.status === 200, "School Paystack webhook was not acknowledged.");
  const schoolDeadline = Date.now() + 5_000;
  let schoolStatus;
  while (Date.now() < schoolDeadline) {
    schoolStatus = await call(origin, "/api/schools/status", { cookie: schoolAdmin.cookie });
    if (schoolStatus.json.workspace?.status === "active") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(schoolStatus?.json.workspace?.status === "active", "Verified Premium Plus payment did not activate the workspace.");
  const studentCreate = await call(origin, "/api/schools/students", {
    method: "POST", cookie: schoolAdmin.cookie,
    body: { name: "Smoke Student", email: "smoke-student@example.com" },
  });
  assert(studentCreate.response.status === 201 && studentCreate.json.temporaryPassword, "School student account creation failed.");
  const student = await login(origin, "smoke-student@example.com", studentCreate.json.temporaryPassword);
  assert(student.profile.mustChangePassword && student.profile.billing.plan === "premium_plus", "School student did not receive the forced password and unlimited plan state.");
  const blockedTutor = await call(origin, "/api/tutor", {
    method: "POST", cookie: student.cookie,
    body: { message: "Explain fractions.", subject: "Mathematics", history: [] },
  });
  const changedPassword = await call(origin, "/api/auth/change-temporary-password", {
    method: "POST", cookie: student.cookie, body: { newPassword: "school-student-new-123" },
  });
  const studyActivity = await call(origin, "/api/study/activity", { method: "POST", cookie: student.cookie, body: { ownerId: student.profile.id } });
  const schoolActivity = await call(origin, "/api/schools/activity", { cookie: schoolAdmin.cookie });
  assert(blockedTutor.response.status === 403 && changedPassword.response.status === 200 && studyActivity.response.status === 200, "Forced school password change flow failed.");
  assert(schoolActivity.response.status === 200 && typeof schoolActivity.json.activity?.[0]?.details === "object", "School activity details were not returned as structured data.");
  console.log("PASS school portal, student access, forced password change, and structured activity feed.");
}

try {
  await run();
  console.log("All production-mode smoke flows passed using isolated SQLite and mocked providers.");
} catch (error) {
  console.error("Smoke test failed:", error instanceof Error ? error.message : error);
  if (stdout.trim()) console.error("API output:\n" + stdout.trim());
  if (stderr.trim()) console.error("API errors:\n" + stderr.trim());
  process.exitCode = 1;
} finally {
  if (keepServer && serverProcess?.exitCode === null) {
    console.log("Production test server remains open at http://localhost:3000.");
    console.log("Test login: smoke-admin@example.com / smoke-password-123.");
    console.log("School login: smoke-school-admin@example.com / smoke-password-123.");
  } else {
    if (serverProcess && serverProcess.exitCode === null) {
      serverProcess.kill("SIGTERM");
      await Promise.race([
        new Promise((resolve) => serverProcess.once("exit", resolve)),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    }
    await rm(tempDir, { recursive: true, force: true });
  }
}
