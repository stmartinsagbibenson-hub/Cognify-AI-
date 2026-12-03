import { motion } from "framer-motion";
import { ArrowRight, CalendarDays, CreditCard, LoaderCircle, ReceiptText, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { BillingLayout } from "../layouts/BillingLayout";

interface Billing { plan: string; subscriptionStatus: string; subscriptionStartedAt: string | null; subscriptionExpiresAt: string | null; cancelAtPeriodEnd: boolean }
interface Payment { reference: string; amountMinor: number; currency: string; status: string; channel: string | null; paidAt: string | null; createdAt: string }
interface BillingStatus { billing: Billing }
interface HistoryResponse { payments: Payment[] }

function date(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value));
}

function amount(value: number, currency: string): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: /^[A-Z]{3}$/.test(currency) ? currency : "NGN", maximumFractionDigits: 0 }).format(value / 100);
}

export function Subscription() {
  const { profile, updateBilling } = useAuth();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const [status, history] = await Promise.all([
      apiRequest<BillingStatus>("/api/billing/status"),
      apiRequest<HistoryResponse>("/api/billing/history"),
    ]);
    setBilling(status.billing);
    setPayments(history.payments);
    if (profile) updateBilling({ ...profile.billing, ...status.billing });
  }, [profile, updateBilling]);

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest<BillingStatus>("/api/billing/status"), apiRequest<HistoryResponse>("/api/billing/history")])
      .then(([status, history]) => {
        if (!active) return;
        setBilling(status.billing); setPayments(history.payments);
        if (profile) updateBilling({ ...profile.billing, ...status.billing });
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Subscription details could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile?.id, updateBilling]);

  const cancel = async () => {
    if (!window.confirm("Cancel renewal for Premium? Your access remains available until the current period ends.")) return;
    setBusy(true); setError("");
    try { await postJson<BillingStatus>("/api/billing/cancel", {}); await refresh(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : "Subscription could not be updated."); }
    finally { setBusy(false); }
  };

  const plan = billing?.plan || profile?.billing.plan || "free";
  const premium = plan === "premium";
  const school = plan === "premium_plus";
  return (
    <BillingLayout eyebrow="Your account" title="Subscription" description="Review your plan, renewal details, and recent payments.">
      {error && <p className="billing-message is-error" role="alert">{error}</p>}
      {loading ? <div className="billing-loading"><LoaderCircle className="loading-spinner" size={20} />Loading subscription</div> : <>
        <motion.section className="billing-summary-card glass-surface" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <div className="billing-summary-main"><span className="billing-plan-icon"><CreditCard size={18} /></span><div><p className="eyebrow">Current plan</p><h2>{school ? "Premium Plus" : premium ? "Premium" : "Free"}</h2><p>{billing?.cancelAtPeriodEnd ? "Renewal is turned off; access continues through this period." : billing?.subscriptionStatus || "Ready when you are"}</p></div></div>
          <span className={`billing-status-tag ${premium || school ? "is-active" : ""}`}>{premium || school ? "Active" : "No paid plan"}</span>
          <div className="billing-summary-details">
            <div><CalendarDays size={16} /><span>Started<strong>{date(billing?.subscriptionStartedAt || null)}</strong></span></div>
            <div><RefreshCw size={16} /><span>{billing?.cancelAtPeriodEnd ? "Access ends" : "Next renewal"}<strong>{date(billing?.subscriptionExpiresAt || null)}</strong></span></div>
          </div>
          {premium && !billing?.cancelAtPeriodEnd && <button type="button" className="button-secondary billing-cancel-button" onClick={cancel} disabled={busy}>{busy ? <LoaderCircle size={15} className="loading-spinner" /> : <X size={15} />}Cancel renewal</button>}
          {!premium && !school && <NavLink to="/pricing" className="button-primary billing-manage-link">Explore Premium<ArrowRight size={15} /></NavLink>}
          {school && <NavLink to="/school" className="button-secondary billing-manage-link"><ShieldCheck size={15} />Open school portal</NavLink>}
        </motion.section>
        <section className="billing-history glass-surface">
          <div className="billing-history-heading"><div><p className="eyebrow">Receipts</p><h2>Payment history</h2></div><ReceiptText size={20} /></div>
          {payments.length ? <div className="billing-table-wrap"><table className="billing-table"><thead><tr><th>Date</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>
            {payments.map((payment) => <tr key={payment.reference}><td>{date(payment.paidAt || payment.createdAt)}</td><td><span className="billing-reference">{payment.reference}</span></td><td>{amount(payment.amountMinor, payment.currency)}</td><td><span className={`billing-payment-status ${payment.status === "succeeded" ? "is-good" : ""}`}>{payment.status.replaceAll("_", " ")}</span></td></tr>)}
          </tbody></table></div> : <div className="billing-empty">No payments to show yet.</div>}
        </section>
      </>}
    </BillingLayout>
  );
}
