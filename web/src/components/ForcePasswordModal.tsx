import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function ForcePasswordModal() {
  const { changeTemporaryPassword, profile } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!profile?.mustChangePassword) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password.length < 10 || password.length > 128) {
      setError("Choose a password between 10 and 128 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("Those passwords do not match.");
      return;
    }
    setBusy(true);
    try { await changeTemporaryPassword(password); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Could not update your password."); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-backdrop forced-password-backdrop">
      <section className="auth-card forced-password-card" role="dialog" aria-modal="true" aria-labelledby="force-password-title">
        <div className="auth-emblem"><KeyRound size={20} /></div>
        <p className="eyebrow">One quick security step</p>
        <h2 id="force-password-title">Choose a personal password</h2>
        <p className="auth-copy">Your school gave you a temporary password. Set a new one to keep your account private.</p>
        <form className="auth-form" onSubmit={submit}>
          <label>New password<input autoComplete="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={10} maxLength={128} required /></label>
          <label>Confirm new password<input autoComplete="new-password" type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={10} maxLength={128} required /></label>
          {error && <p className="form-message error-message" role="alert">{error}</p>}
          <button className="button-primary auth-submit" disabled={busy} type="submit"><ShieldCheck size={17} />{busy ? "Saving…" : "Save password"}</button>
        </form>
      </section>
    </div>
  );
}
