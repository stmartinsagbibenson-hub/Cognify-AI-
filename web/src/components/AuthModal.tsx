import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Apple, CheckCircle2, Mail, Phone, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { CognifyMark } from "./CognifyMark";
import { useAuth } from "../context/AuthContext";

type AuthMode = "login" | "signup" | "reset" | "verify" | "phone";

export function AuthModal() {
  const { providers, signIn, signUp, verifyEmail, resendVerification, requestPasswordReset, resetPassword, sendPhoneCode, verifyPhoneCode } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accountType, setAccountType] = useState<"individual" | "school_admin">("individual");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneSent, setPhoneSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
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
        const result = await signUp({ name, email, password, accountType });
        setEmail(result.email);
        setMode("verify");
        setMessage(result.verificationEmailStatus === "sent"
          ? "Your profile is ready. Check your email for a verification link."
          : "Your profile is ready, but the verification email could not be sent. Try resending the link.");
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

  const title = mode === "signup" ? "Make room to grow" : mode === "reset" ? (resetToken ? "Set a new password" : "Reset your password") : mode === "verify" ? "Check your inbox" : mode === "phone" ? "Sign in with your phone" : "Welcome back";
  const showEmail = mode === "login" || mode === "signup";
  const showPassword = mode === "login" || (mode === "signup") || (mode === "reset" && Boolean(resetToken));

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

      <motion.section className="auth-card auth-main-card liquid-glass" role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <AnimatePresence mode="wait">
          <motion.div key={mode} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
            <div className="auth-mobile-brand"><span className="brand-mark"><CognifyMark /></span>Cognify</div>
            <p className="eyebrow">Your study space</p>
            <h2 id="auth-title">{title}</h2>
            <p className="auth-copy">{mode === "signup" ? "Create your account and make learning feel more manageable." : mode === "phone" ? "We will send a short code to your Nigerian mobile number." : mode === "verify" ? "Use the link we sent to finish setting up your profile." : "Pick up where you left off."}</p>

            {mode === "login" && <div className="auth-provider-row">
              {providers.google && <a className="provider-button" href="/auth/google/start"><span className="google-g">G</span>Continue with Google</a>}
              {providers.apple && <a className="provider-button" href="/auth/apple/start"><Apple size={17} />Continue with Apple</a>}
            </div>}

            {(mode === "login" && (providers.google || providers.apple)) && <div className="auth-divider"><span>or use email</span></div>}

            <form className="auth-form" onSubmit={submit}>
              {mode === "signup" && <label>Your name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required /></label>}
              {mode === "signup" && <label>Account type<select value={accountType} onChange={(event) => setAccountType(event.target.value as "individual" | "school_admin")}><option value="individual">Individual learner</option><option value="school_admin">School administrator</option></select></label>}
              {showEmail && <label>Email address<span className="input-wrap"><Mail size={16} /><input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></span></label>}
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
            </form>

            {mode === "login" && providers.phone && <button type="button" className="text-action phone-action" onClick={() => { setPhoneSent(false); changeMode("phone"); }}><Phone size={15} />Use phone instead</button>}
            {mode === "login" && needsVerification && <button type="button" className="text-action back-action" onClick={() => changeMode("verify")}>Resend verification link</button>}
            {mode === "login" && <div className="auth-links"><button type="button" className="text-action" onClick={() => changeMode("reset")}>Forgot password?</button><button type="button" className="text-action" onClick={() => changeMode("signup")}>Create an account <ArrowRight size={14} /></button></div>}
            {mode !== "login" && mode !== "verify" && <button type="button" className="text-action back-action" onClick={() => changeMode("login")}><ArrowLeft size={15} />Back to sign in</button>}
            {mode === "verify" && !verificationToken && <button type="button" className="text-action back-action" onClick={() => changeMode("login")}><ArrowLeft size={15} />Back to sign in</button>}
            <p className="auth-privacy"><ShieldCheck size={14} />Your account details stay protected.</p>
          </motion.div>
        </AnimatePresence>
      </motion.section>
    </div>
  );
}
