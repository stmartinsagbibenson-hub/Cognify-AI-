import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, CircleAlert, Clock3, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, useSearchParams } from "react-router-dom";
import { apiRequest } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { BillingLayout } from "../layouts/BillingLayout";

interface CheckoutStatus { status: string; verificationStatus: string; billing: { plan: string; usageUsed: number; usageLimit: number | null; usageRemaining: number | null; usageResetAt: string; subscriptionStatus: string; subscriptionStartedAt: string | null; subscriptionExpiresAt: string | null; cancelAtPeriodEnd: boolean; suspended: boolean; suspensionReason: string | null; isAdmin: boolean } }

export function PaymentResult() {
  const [params] = useSearchParams();
  const { updateBilling } = useAuth();
  const reference = params.get("reference") || params.get("trxref") || "";
  const schoolCheckout = params.get("product") === "school";
  const [status, setStatus] = useState("pending");
  const [error, setError] = useState("");
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!reference) { setError("This payment link is missing its reference."); return; }
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const query = new URLSearchParams({ reference });
        const result = await apiRequest<CheckoutStatus>(`/api/billing/checkout-status?${query.toString()}`);
        if (!active) return;
        setStatus(result.status);
        if (result.billing) updateBilling(result.billing);
        if (["succeeded", "failed", "review_required"].includes(result.status)) return;
      } catch (reason) {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Payment status could not be checked.");
      }
      attempts += 1;
      if (attempts >= 24) { setTimedOut(true); return; }
      timer = setTimeout(poll, 5_000);
    };
    void poll();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [reference, updateBilling]);

  const paid = status === "succeeded";
  const failed = status === "failed";
  const review = status === "review_required";
  const productName = schoolCheckout ? "Premium Plus" : "Premium";
  const heading = !reference ? "Payment status unavailable" : paid ? `${productName} is ready` : failed ? "Payment wasn’t completed" : review ? "We’re checking this payment" : timedOut ? "Payment is still processing" : "Confirming your payment";
  const description = paid ? `Your verified payment is complete and ${schoolCheckout ? "your school workspace" : "your individual account"} has ${productName} access.` : failed ? "No subscription was activated. You can return to pricing and try again." : review ? "We could not match the payment details yet. Cognify will not grant access until Paystack confirms them." : timedOut ? "Paystack is taking longer than usual. You can check your subscription again in a moment." : "Paystack is securely confirming the transaction. This page will update automatically.";
  return (
    <BillingLayout eyebrow="Secure checkout" title="Payment result" description="Your subscription activates only after server-side verification.">
      <motion.section className={`billing-result-card glass-surface ${paid ? "result-success" : failed || review ? "result-warning" : ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <span className="billing-result-icon">{paid ? <CheckCircle2 size={24} /> : failed || review ? <CircleAlert size={24} /> : timedOut ? <Clock3 size={24} /> : <LoaderCircle className="loading-spinner" size={24} />}</span>
        <p className="eyebrow">{paid ? "Payment confirmed" : failed ? "Checkout ended" : review ? "Manual review" : "Checking with Paystack"}</p>
        <h2>{heading}</h2><p>{description}</p>
        {reference && <div className="billing-result-reference"><span>Payment reference</span><strong>{reference}</strong></div>}
        {error && <p className="billing-message is-error" role="alert">{error}</p>}
        <div className="billing-result-actions">
          {paid ? <NavLink className="button-primary" to={schoolCheckout ? "/school" : "/subscription"}>{schoolCheckout ? "Open school portal" : "View subscription"}<ArrowRight size={15} /></NavLink> : <NavLink className="button-secondary" to={schoolCheckout ? "/school" : "/pricing"}><RefreshCw size={15} />{schoolCheckout ? "Return to school portal" : "Return to plans"}</NavLink>}
          {timedOut && <span className="billing-poll-note">Status checks paused after two minutes.</span>}
        </div>
      </motion.section>
    </BillingLayout>
  );
}
