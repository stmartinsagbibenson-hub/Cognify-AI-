import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Apple, BriefcaseBusiness, CheckCircle2, GraduationCap, Mail, Phone, ShieldCheck, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../api/client";
import { CognifyMark } from "./CognifyMark";
import { useAuth, type AccountCategory } from "../context/AuthContext";

type AuthMode = "login" | "account-type" | "signup" | "reset" | "verify" | "phone";

interface GoogleIdentityConfiguration {
  client_id: string;
  nonce: string;
  callback: (response: { credential?: string }) => void;
}

interface GoogleIdentityButtonOptions {
  type: "standard";
  theme: "outline";
  size: "large";
  text: "continue_with";
  shape: "rectangular";
  logo_alignment: "left";
  width: number;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (configuration: GoogleIdentityConfiguration) => void;
          renderButton: (parent: HTMLElement, options: GoogleIdentityButtonOptions) => void;
        };
      };
    };
  }
}

let googleIdentityScriptPromise: Promise<void> | null = null;
let googleSignInConfigPromise: Promise<{ clientId: string; nonce: string }> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve();
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;

  const existing = document.querySelector<HTMLScriptElement>("script[data-cognify-google-identity]");
  const script = existing || document.createElement("script");
  googleIdentityScriptPromise = new Promise((resolve, reject) => {
    script.addEventListener("load", () => {
      if (window.google?.accounts.id) resolve();
      else {
        script.remove();
        googleIdentityScriptPromise = null;
        reject(new Error("Google sign-in could not be loaded."));
      }
    }, { once: true });
    script.addEventListener("error", () => {
      script.remove();
      googleIdentityScriptPromise = null;
      reject(new Error("Google sign-in could not be loaded."));
    }, { once: true });
    if (!existing) {
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.dataset.cognifyGoogleIdentity = "true";
      document.head.appendChild(script);
    }
  });
  return googleIdentityScriptPromise;
}

function getGoogleSignInConfig(): Promise<{ clientId: string; nonce: string }> {
  if (!googleSignInConfigPromise) {
    googleSignInConfigPromise = apiRequest<{ clientId: string; nonce: string }>("/api/auth/google/gis-config")
      .finally(() => { googleSignInConfigPromise = null; });
  }
  return googleSignInConfigPromise;
}

export function AuthModal() {
  const { providers, signIn, signUp, verifyEmail, resendVerification, requestPasswordReset, resetPassword, sendPhoneCode, verifyPhoneCode } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accountCategory, setAccountCategory] = useState<AccountCategory>("individual");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationEmail, setOrganizationEmail] = useState("");
  const [organizationType, setOrganizationType] = useState("");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [sizeCount, setSizeCount] = useState("");
  const [staffCount, setStaffCount] = useState("");
  const [intendedLearners, setIntendedLearners] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneSent, setPhoneSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const [verificationToken, setVerificationToken] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const verify = hash.get("verifyEmail");
    const reset = hash.get("resetPassword");
    if (verify) { setVerificationToken(verify); setMode("verify"); }
    else if (reset) { setResetToken(reset); setMode("reset"); }
    const query = new URLSearchParams(window.location.search);
    if (query.has("google_error") || query.has("apple_error")) {
      setError("That sign-in did not finish. Please try again.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (mode !== "login" || !providers.google) return;
    const container = googleButtonRef.current;
    if (!container) return;
    let active = true;
    let renderedWidth = 0;
    let resizeObserver: ResizeObserver | null = null;

    const renderButton = () => {
      const width = Math.floor(container.getBoundingClientRect().width);
      if (!active || !window.google?.accounts.id || width < 200 || width === renderedWidth) return;
      renderedWidth = width;
      container.replaceChildren();
      window.google.accounts.id.renderButton(container, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "left",
        width: Math.min(400, width),
      });
    };

    const initialize = async () => {
      const [googleConfig] = await Promise.all([getGoogleSignInConfig(), loadGoogleIdentityScript()]);
      if (!active) return;
      window.google?.accounts.id.initialize({
        client_id: googleConfig.clientId,
        nonce: googleConfig.nonce,
        callback: (response) => {
          if (!response.credential) {
            window.location.assign("/?google_error=failed");
            return;
          }
          void apiRequest<{ redirect?: string }>("/api/auth/google/gis-callback", {
            method: "POST",
            body: JSON.stringify({ credential: response.credential, nonce: googleConfig.nonce }),
          }).then((result) => {
            window.location.assign(result.redirect || "/");
          }).catch(() => {
            window.location.assign("/?google_error=failed");
          });
        },
      });
      renderButton();
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(renderButton);
        resizeObserver.observe(container);
      } else {
        window.addEventListener("resize", renderButton);
      }
    };

    void initialize().catch(() => {
      if (active) setError("Google sign-in is unavailable right now. Please try again.");
    });
    return () => {
      active = false;
      resizeObserver?.disconnect();
      window.removeEventListener("resize", renderButton);
      container.replaceChildren();
    };
  }, [mode, providers.google]);

  const changeMode = (next: AuthMode) => {
    setError("");
    setMessage("");
    setNeedsVerification(false);
    setMode(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(email, password);
      } else if (mode === "signup") {
        if (password !== confirmation) throw new Error("Those passwords do not match.");
        const organization = accountCategory === "individual" ? undefined : {
          organizationName,
          organizationEmail: accountCategory === "business" ? email : organizationEmail,
          organizationType,
          location,
          website,
          contactPhone,
          sizeCount: Number(sizeCount),
          ...(accountCategory === "school" ? { staffCount: Number(staffCount) } : {}),
          intendedLearners: Number(intendedLearners),
        };
        const result = await signUp({ name, email, password, accountCategory, ...(organization ? { organization } : {}) });
        setEmail(result.email);
        setMode("verify");
        setMessage(result.verificationEmailStatus === "sent"
          ? "Your account is ready. Check your email for a verification link."
          : "Your account is ready, but the verification email could not be sent. Try resending the link.");
      } else if (mode === "verify") {
        if (!verificationToken) {
          await resendVerification(email);
          setMessage("If your profile needs verification, a fresh link has been sent.");
        } else {
          await verifyEmail(verificationToken);
          setVerificationToken("");
          window.history.replaceState({}, "", window.location.pathname);
          setMode("login");
          setMessage("Email verified. Sign in to continue.");
        }
      } else if (mode === "reset") {
        if (!resetToken) {
          await requestPasswordReset(email);
          setMessage("If a verified profile exists for that address, a reset link has been sent.");
        } else {
          if (password !== confirmation) throw new Error("Those passwords do not match.");
          await resetPassword(resetToken, password);
          setResetToken("");
          window.history.replaceState({}, "", window.location.pathname);
          setMode("login");
          setMessage("Password updated. Sign in with your new password.");
        }
      } else if (mode === "phone") {
        if (!phoneSent) {
          const result = await sendPhoneCode(phone);
          setPhone(result.phone);
          setPhoneSent(true);
          setMessage("A sign-in code is on its way.");
        } else {
          await verifyPhoneCode({ phone, code: phoneCode, ...(name.trim() ? { name } : {}) });
        }
      }
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 403 && requestError.payload && typeof requestError.payload === "object" && "emailVerificationRequired" in requestError.payload) {
        setNeedsVerification(true);
      }
      setError(requestError instanceof Error ? requestError.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "account-type" ? "Choose your account type"
    : mode === "signup" ? (accountCategory === "school" ? "Set up your school" : accountCategory === "business" ? "Set up your business" : "Make room to grow")
      : mode === "reset" ? (resetToken ? "Set a new password" : "Reset your password")
        : mode === "verify" ? "Check your inbox"
          : mode === "phone" ? "Sign in with your phone" : "Welcome back";
  const copy = mode === "account-type" ? "Choose the profile that best describes how you will use Cognify."
    : mode === "signup" && accountCategory === "school" ? "Create an administrator account and add your school details."
      : mode === "signup" && accountCategory === "business" ? "Create a business profile for your organization and learners."
        : mode === "signup" ? "Create your account and make learning feel more manageable."
          : mode === "phone" ? "We will send a short code to your Nigerian mobile number."
            : mode === "verify" ? "Use the link we sent to finish setting up your profile."
              : "Pick up where you left off.";
  const showEmail = mode === "login" || mode === "signup";
  const showPassword = mode === "login" || mode === "signup" || (mode === "reset" && Boolean(resetToken));
  const registrationNameLabel = accountCategory === "school" ? "Administrator's full name"
    : accountCategory === "business" ? "Contact person's full name" : "Full name";

  return (
    <div className="auth-gate">
      <motion.div className="auth-art-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
        <div className="auth-brand"><span className="brand-mark"><CognifyMark /></span><span>Cognify</span></div>
        <div className="auth-art-copy">
          <p className="eyebrow">Made for your study goals</p>
          <h1>Your JAMB prep,<br />at your pace.</h1>
          <p>Revise your subjects, practise questions, and keep your progress in one place.</p>
        </div>
        <div className="auth-art-note"><CheckCircle2 size={17} /><span>A steady routine, built around you</span></div>
      </motion.div>

      <motion.section className={"auth-card auth-main-card liquid-glass" + (mode === "signup" || mode === "account-type" ? " auth-registration-card" : "")} role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <AnimatePresence mode="wait">
          <motion.div key={mode} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
            <div className="auth-mobile-brand"><span className="brand-mark"><CognifyMark /></span>Cognify</div>
            <p className="eyebrow">Your study space</p>
            <h2 id="auth-title">{title}</h2>
            <p className="auth-copy">{copy}</p>

            {mode === "account-type" && <>
              <div className="account-type-grid" aria-label="Account type">
                <button type="button" aria-pressed={accountCategory === "individual"} className={"account-type-card" + (accountCategory === "individual" ? " selected" : "")} onClick={() => setAccountCategory("individual")}>
                  <span className="account-type-icon"><UserRound size={21} /></span><strong>Personal / Individual</strong><span>For learners using Cognify for their own study goals.</span>
                </button>
                <button type="button" aria-pressed={accountCategory === "business"} className={"account-type-card" + (accountCategory === "business" ? " selected" : "")} onClick={() => setAccountCategory("business")}>
                  <span className="account-type-icon"><BriefcaseBusiness size={21} /></span><strong>Business</strong><span>For companies, training providers, and business learners.</span>
                </button>
                <button type="button" aria-pressed={accountCategory === "school"} className={"account-type-card" + (accountCategory === "school" ? " selected" : "")} onClick={() => setAccountCategory("school")}>
                  <span className="account-type-icon"><GraduationCap size={21} /></span><strong>School</strong><span>For schools and institutions preparing to support students.</span>
                </button>
              </div>
              {error && <p className="form-message error-message" role="alert">{error}</p>}
              <button className="button-primary auth-submit" type="button" onClick={() => changeMode("signup")}>Continue <ArrowRight size={17} /></button>
              <button type="button" className="text-action back-action" onClick={() => changeMode("login")}><ArrowLeft size={15} />Back to sign in</button>
            </>}

            {mode === "login" && <div className="auth-provider-row">
              {providers.google && <div className="google-signin-host" ref={googleButtonRef} aria-label="Continue with Google" />}
              {providers.apple && <a className="provider-button" href="/auth/apple/start"><Apple size={17} />Continue with Apple</a>}
            </div>}

            {(mode === "login" && (providers.google || providers.apple)) && <div className="auth-divider"><span>or use email</span></div>}

            {(mode === "login" || mode === "signup" || mode === "phone" || mode === "verify" || mode === "reset") && <form className="auth-form" onSubmit={submit}>
              {mode === "signup" && <label>{registrationNameLabel}<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required /></label>}
              {mode === "signup" && accountCategory !== "individual" && <>
                <label>{accountCategory === "school" ? "School name" : "Business or organization name"}<input autoComplete="organization" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} maxLength={120} required /></label>
                {accountCategory === "school" && <label>School email address<input autoComplete="email" type="email" value={organizationEmail} onChange={(event) => setOrganizationEmail(event.target.value)} required /></label>}
                {accountCategory === "business" && <label>Business type or industry<input value={organizationType} onChange={(event) => setOrganizationType(event.target.value)} maxLength={80} placeholder="For example, professional training" required /></label>}
                {accountCategory === "school" && <label>School type<select value={organizationType} onChange={(event) => setOrganizationType(event.target.value)} required><option value="">Choose a school type</option><option>Primary</option><option>Secondary</option><option>Tertiary</option><option>Other</option></select></label>}
                {accountCategory === "school" && <label>School location<input autoComplete="address-level2" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={180} required /></label>}
                {accountCategory === "business" && <label>Business location <span className="optional-label">Optional</span><input autoComplete="address-level2" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={180} /></label>}
                {accountCategory === "school" && <label>School website <span className="optional-label">Optional</span><input type="url" autoComplete="url" placeholder="https://" value={website} onChange={(event) => setWebsite(event.target.value)} maxLength={240} /></label>}
                {accountCategory === "business" && <label>Business website <span className="optional-label">Optional</span><input type="url" autoComplete="url" placeholder="https://" value={website} onChange={(event) => setWebsite(event.target.value)} maxLength={240} /></label>}
                <label>Contact phone<input autoComplete="tel" type="tel" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} maxLength={24} required /></label>
                <div className="auth-number-grid">
                  <label>{accountCategory === "school" ? "Total students" : "Number of employees"}<input type="number" min="1" max="10000000" value={sizeCount} onChange={(event) => setSizeCount(event.target.value)} required /></label>
                  {accountCategory === "school" && <label>Teachers or staff<input type="number" min="1" max="10000000" value={staffCount} onChange={(event) => setStaffCount(event.target.value)} required /></label>}
                  <label>Intended learner accounts<input type="number" min="1" max="10000000" value={intendedLearners} onChange={(event) => setIntendedLearners(event.target.value)} required /></label>
                </div>
              </>}
              {showEmail && <label>{mode === "signup" && accountCategory === "school" ? "Administrator email address" : mode === "signup" && accountCategory === "business" ? "Business account email" : "Email address"}<span className="input-wrap"><Mail size={16} /><input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></span></label>}
              {showPassword && <label>{mode === "reset" ? "New password" : "Password"}<input autoComplete={mode === "login" ? "current-password" : "new-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={10} maxLength={128} required /></label>}
              {(mode === "signup" || (mode === "reset" && Boolean(resetToken))) && <label>Confirm password<input autoComplete="new-password" type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={10} maxLength={128} required /></label>}
              {mode === "phone" && <>
                {!phoneSent && <label>Phone number<span className="input-wrap"><Phone size={16} /><input autoComplete="tel" inputMode="tel" placeholder="0801 234 5678" value={phone} onChange={(event) => setPhone(event.target.value)} required /></span></label>}
                {phoneSent && <><label>Sign-in code<input autoComplete="one-time-code" inputMode="numeric" value={phoneCode} onChange={(event) => setPhoneCode(event.target.value)} minLength={6} maxLength={6} required /></label><label>Your name (optional)<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} /></label></>}
              </>}
              {mode === "verify" && !verificationToken && <label>Email address<span className="input-wrap"><Mail size={16} /><input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></span></label>}
              {mode === "reset" && !resetToken && <label>Email address<span className="input-wrap"><Mail size={16} /><input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></span></label>}
              {error && <p className="form-message error-message" role="alert">{error}</p>}
              {message && <p className="form-message success-message" role="status"><CheckCircle2 size={16} />{message}</p>}
              <button className="button-primary auth-submit" type="submit" disabled={busy}>
                {mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : mode === "phone" ? (phoneSent ? "Verify code" : "Send code") : mode === "verify" ? (verificationToken ? "Verify email" : "Resend verification link") : resetToken ? "Save new password" : "Send reset link"}
                <ArrowRight size={17} />
              </button>
            </form>}

            {mode === "login" && providers.phone && <button type="button" className="text-action phone-action" onClick={() => { setPhoneSent(false); changeMode("phone"); }}><Phone size={15} />Use phone instead</button>}
            {mode === "login" && needsVerification && <button type="button" className="text-action back-action" onClick={() => changeMode("verify")}>Resend verification link</button>}
            {mode === "login" && <div className="auth-links"><button type="button" className="text-action" onClick={() => changeMode("reset")}>Forgot password?</button><button type="button" className="text-action" onClick={() => changeMode("account-type")}>Create an account <ArrowRight size={14} /></button></div>}
            {mode === "signup" && <button type="button" className="text-action back-action" onClick={() => changeMode("account-type")}><ArrowLeft size={15} />Change account type</button>}
            {mode !== "login" && mode !== "account-type" && mode !== "signup" && mode !== "verify" && <button type="button" className="text-action back-action" onClick={() => changeMode("login")}><ArrowLeft size={15} />Back to sign in</button>}
            {mode === "verify" && !verificationToken && <button type="button" className="text-action back-action" onClick={() => changeMode("login")}><ArrowLeft size={15} />Back to sign in</button>}
            {mode !== "account-type" && <p className="auth-privacy"><ShieldCheck size={14} />Your account details stay protected.</p>}
          </motion.div>
        </AnimatePresence>
      </motion.section>
    </div>
  );
}
