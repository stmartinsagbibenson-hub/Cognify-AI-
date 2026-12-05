import { motion } from "framer-motion";
import { Check, CreditCard, KeyRound, LoaderCircle, LockKeyhole, PauseCircle, ReceiptText, RefreshCw, Settings2, ShieldCheck, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth } from "../context/AuthContext";
import "./Admin.css";

interface AdminSettings { freeUsageLimit: number; premiumPriceNgn: number; paymentConfigured: boolean }
interface AdminUser {
  id: string; name: string; email: string; accountType: string; plan: string; usageUsed: number;
  usageResetAt: string; subscriptionStatus: string; subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null; suspendedAt: string | null; suspensionReason: string | null; createdAt: string;
}
interface AdminPayment {
  reference: string; name: string; email: string; amountMinor: number; currency: string; status: string;
  channel: string | null; paidAt: string | null; createdAt: string; product: string;
}
interface AdminSubscription {
  id: string; name: string; email: string; status: string; amountMinor: number; currency: string;
  startedAt: string | null; expiresAt: string; cancelAtPeriodEnd: number; product: string;
}
interface AdminOverview { settings: AdminSettings; users: AdminUser[]; payments: AdminPayment[]; activeSubscriptions: AdminSubscription[] }

function date(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value));
}

function money(minor: number, currency: string): string {
  const code = /^[A-Z]{3}$/.test(currency) ? currency : "NGN";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: code, maximumFractionDigits: 0 }).format(minor / 100);
}

function titleCase(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function Admin() {
  const { profile } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [key, setKey] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [changingUser, setChangingUser] = useState("");
  const [freeLimit, setFreeLimit] = useState("15");
  const [premiumPrice, setPremiumPrice] = useState("3200");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const result = await apiRequest<AdminOverview>("/api/admin/overview");
    setOverview(result);
    setFreeLimit(String(result.settings.freeUsageLimit));
    setPremiumPrice(String(result.settings.premiumPriceNgn));
  }, []);

  useEffect(() => {
    if (!profile?.billing.isAdmin) {
      setLoading(false);
      return;
    }
    let current = true;
    apiRequest<AdminOverview>("/api/admin/overview")
      .then((result) => {
        if (!current) return;
        setOverview(result);
        setFreeLimit(String(result.settings.freeUsageLimit));
        setPremiumPrice(String(result.settings.premiumPriceNgn));
      })
      .catch((reason: unknown) => {
        if (current && !(reason instanceof ApiError && reason.status === 403)) {
          setError(reason instanceof Error ? reason.message : "The admin overview could not be loaded.");
        }
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [profile?.billing.isAdmin]);

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnlocking(true);
    setError("");
    setNotice("");
    try {
      await postJson<{ unlocked: boolean }>("/api/admin/unlock", { key });
      setKey("");
      await refresh();
    } catch (reason) {
      setKey("");
      setError(reason instanceof Error ? reason.message : "Admin access could not be unlocked.");
    } finally {
      setUnlocking(false);
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await postJson<{ settings: AdminSettings }>("/api/admin/settings", {
        freeUsageLimit: Number(freeLimit), premiumPriceNgn: Number(premiumPrice),
      });
      await refresh();
      setNotice("Plan settings saved. New Premium checkouts will use the updated price.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Plan settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function setAccess(user: AdminUser) {
    const action = user.suspendedAt ? "restore" : "suspend";
    const reason = action === "suspend"
      ? window.prompt("Why is this account being paused?", "Manually paused by an administrator.")
      : "";
    if (action === "suspend" && (!reason || !reason.trim())) return;
    setChangingUser(user.id);
    setError("");
    setNotice("");
    try {
      await postJson(`/api/admin/users/${encodeURIComponent(user.id)}/access`, { action, reason });
      await refresh();
      setNotice(action === "suspend" ? "Account access paused." : "Account access restored.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account access could not be changed.");
    } finally {
      setChangingUser("");
    }
  }

  if (!profile?.billing.isAdmin) {
    return <section className="admin-page"><div className="admin-heading"><span className="admin-heading-icon"><ShieldCheck size={20} /></span><div><p className="eyebrow">Cognify control room</p><h1>Administration</h1></div></div><div className="admin-card glass-surface"><p className="admin-feedback is-error">This account is not configured for admin access.</p></div></section>;
  }

  return (
    <motion.section className="admin-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24 }}>
      <header className="admin-heading">
        <span className="admin-heading-icon"><ShieldCheck size={20} /></span>
        <div><p className="eyebrow">Cognify control room</p><h1>Administration</h1><p>Manage platform access and billing configuration.</p></div>
      </header>

      {error && <p className="admin-feedback is-error" role="alert">{error}</p>}
      {notice && <p className="admin-feedback is-good" role="status"><Check size={15} />{notice}</p>}

      {loading ? <div className="admin-loading"><LoaderCircle size={19} className="loading-spinner" />Loading admin access</div> : !overview ? (
        <form className="admin-card admin-unlock glass-surface" onSubmit={unlock}>
          <div className="admin-card-title"><span className="admin-section-icon"><LockKeyhole size={18} /></span><div><p className="eyebrow">Restricted access</p><h2>Unlock the control room</h2></div></div>
          <label>Signed-in account<input type="text" value={profile.email} readOnly /></label>
          <label>Server access key<input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder="Enter the server access key" required /></label>
          <button className="button-primary admin-submit" type="submit" disabled={unlocking || !key}>{unlocking ? <LoaderCircle size={16} className="loading-spinner" /> : <KeyRound size={16} />}{unlocking ? "Unlocking" : "Unlock admin"}</button>
          <p className="admin-note">Your key is sent to the server for verification and is never saved in this browser.</p>
        </form>
      ) : <>
        <div className="admin-overview-bar"><span><ShieldCheck size={16} />Admin session active</span><button type="button" className="admin-refresh" onClick={() => { setError(""); void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Refresh failed.")); }}><RefreshCw size={15} />Refresh data</button></div>

        <form className="admin-card admin-settings-card glass-surface" onSubmit={saveSettings}>
          <div className="admin-card-title"><span className="admin-section-icon"><Settings2 size={18} /></span><div><p className="eyebrow">Platform configuration</p><h2>Pricing and free usage</h2></div></div>
          <div className="admin-fields">
            <label>Free AI uses per 30 days<input type="number" min="1" max="1000" step="1" value={freeLimit} onChange={(event) => setFreeLimit(event.target.value)} required /></label>
            <label>Premium price per month (NGN)<input type="number" min="50" max="10000000" step="1" value={premiumPrice} onChange={(event) => setPremiumPrice(event.target.value)} required /></label>
            <button className="button-primary admin-submit" type="submit" disabled={saving}>{saving ? <LoaderCircle size={16} className="loading-spinner" /> : <Check size={16} />}{saving ? "Saving" : "Save settings"}</button>
          </div>
          <p className="admin-note">Changing Premium pricing affects future checkouts. Existing subscriptions keep their original price. Paystack {overview.settings.paymentConfigured ? "is configured for this environment" : "is not configured for this environment"}.</p>
        </form>

        <section className="admin-card glass-surface">
          <div className="admin-card-title admin-table-title"><span className="admin-section-icon"><Users size={18} /></span><div><p className="eyebrow">Account access</p><h2>Users <span className="admin-count">{overview.users.length}</span></h2></div></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>User</th><th>Account</th><th>Plan</th><th>Usage</th><th>Subscription</th><th>Access</th><th>Action</th></tr></thead><tbody>
            {overview.users.map((user) => <tr key={user.id}>
              <td><strong>{user.name}</strong><small>{user.email}</small></td><td>{titleCase(user.accountType)}</td><td>{titleCase(user.plan)}</td>
              <td>{user.plan === "premium" ? `${user.usageUsed} used` : `${user.usageUsed} / ${overview.settings.freeUsageLimit}`}</td>
              <td>{titleCase(user.subscriptionStatus || "inactive")}</td>
              <td><span className={`admin-status ${user.suspendedAt ? "is-paused" : "is-active"}`}>{user.suspendedAt ? "Paused" : "Active"}</span></td>
              <td><button type="button" className="admin-row-action" disabled={changingUser === user.id || (user.id === profile.id && !user.suspendedAt)} onClick={() => void setAccess(user)}>{changingUser === user.id ? <LoaderCircle size={14} className="loading-spinner" /> : <PauseCircle size={14} />}{user.suspendedAt ? "Restore" : "Suspend"}</button></td>
            </tr>)}
            {!overview.users.length && <tr><td colSpan={7} className="admin-empty">No accounts yet.</td></tr>}
          </tbody></table></div>
        </section>

        <section className="admin-card glass-surface">
          <div className="admin-card-title"><span className="admin-section-icon"><CreditCard size={18} /></span><div><p className="eyebrow">Recurring billing</p><h2>Active subscriptions</h2></div></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Account</th><th>Product</th><th>Status</th><th>Price</th><th>Renewal / expiry</th></tr></thead><tbody>
            {overview.activeSubscriptions.map((item) => <tr key={`${item.product}-${item.id}`}><td><strong>{item.name}</strong><small>{item.email}</small></td><td>{titleCase(item.product)}</td><td>{titleCase(item.status)}{item.cancelAtPeriodEnd ? " · Ends this period" : ""}</td><td>{money(item.amountMinor, item.currency)}{item.product === "school" ? " / year" : " / month"}</td><td>{date(item.expiresAt)}</td></tr>)}
            {!overview.activeSubscriptions.length && <tr><td colSpan={5} className="admin-empty">No active subscriptions yet.</td></tr>}
          </tbody></table></div>
        </section>

        <section className="admin-card glass-surface">
          <div className="admin-card-title"><span className="admin-section-icon"><ReceiptText size={18} /></span><div><p className="eyebrow">Transaction records</p><h2>Recent payments</h2></div></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Account</th><th>Type</th><th>Reference</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead><tbody>
            {overview.payments.map((item) => <tr key={item.reference}><td><strong>{item.name}</strong><small>{item.email}</small></td><td>{titleCase(item.product)}</td><td><span className="admin-reference">{item.reference}</span></td><td>{money(item.amountMinor, item.currency)}</td><td>{titleCase(item.status)}</td><td>{date(item.paidAt || item.createdAt)}</td></tr>)}
            {!overview.payments.length && <tr><td colSpan={6} className="admin-empty">No payment records yet.</td></tr>}
          </tbody></table></div>
        </section>
      </>}
    </motion.section>
  );
}
