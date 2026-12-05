import { motion } from "framer-motion";
import { ArrowRight, Check, CreditCard, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { BillingLayout } from "../layouts/BillingLayout";

interface PricingInfo {
  freeUsageLimit: number;
  premiumPriceNgn: number;
  currency: string;
  interval: string;
  paymentConfigured: boolean;
  freeFeatures: string[];
  premiumFeatures: string[];
}
interface CheckoutResponse { authorizationUrl: string; reference: string }

function money(amount: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount);
}

export function Pricing() {
  const { profile } = useAuth();
  const [pricing, setPricing] = useState<PricingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<PricingInfo>("/api/billing/pricing").then((value) => { if (active) setPricing(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Plans could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const startCheckout = async () => {
    setError(""); setCheckoutBusy(true);
    try {
      const result = await postJson<CheckoutResponse>("/api/billing/checkout", {});
      window.location.assign(result.authorizationUrl);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Paystack checkout could not be opened.");
      setCheckoutBusy(false);
    }
  };

  const isPremium = profile?.billing.plan === "premium";
  const isSchool = profile?.billing.plan === "premium_plus";
  return (
    <BillingLayout eyebrow="Plans and billing" title="Choose how you learn" description="Keep your study tools in one place and get more room to practice.">
      {error && <p className="billing-message is-error" role="alert">{error}</p>}
      {loading ? <div className="billing-loading"><LoaderCircle className="loading-spinner" size={20} />Loading plan details</div> : pricing && (
        <>
          {!pricing.paymentConfigured && <div className="billing-notice"><ShieldCheck size={17} /><span>Paystack checkout is currently unavailable. The server must be configured with credentials for this environment before checkout can open.</span></div>}
          <div className="billing-plan-grid">
            <motion.article className="billing-plan-card glass-surface" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
              <div className="billing-plan-top"><span className="billing-plan-icon"><CreditCard size={18} /></span><span className="billing-status-pill">{!isPremium && !isSchool ? "Your current plan" : "Starter"}</span></div>
              <h2>Free</h2><p className="billing-plan-description">A calm place to build a steady study habit.</p>
              <p className="billing-price">₦0 <span>forever</span></p>
              <ul>{pricing.freeFeatures.map((feature) => <li key={feature}><Check size={15} />{feature}</li>)}</ul>
              <NavLink to="/" className="button-secondary billing-plan-action">Continue learning<ArrowRight size={15} /></NavLink>
            </motion.article>
            <motion.article className="billing-plan-card billing-plan-featured glass-surface" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
              <div className="billing-plan-top"><span className="billing-plan-icon"><CreditCard size={18} /></span><span className="billing-status-pill featured-pill">{isPremium ? "Your current plan" : "For focused learners"}</span></div>
              <h2>Premium</h2><p className="billing-plan-description">More practice and personalized help, without a monthly usage cap.</p>
              <p className="billing-price">{money(pricing.premiumPriceNgn)} <span>/ month</span></p>
              <ul>{pricing.premiumFeatures.map((feature) => <li key={feature}><Check size={15} />{feature}</li>)}</ul>
              {isPremium || isSchool ? (
                <NavLink to="/subscription" className="button-primary billing-plan-action">Manage subscription<ArrowRight size={15} /></NavLink>
              ) : (
                <button type="button" className="button-primary billing-plan-action" onClick={startCheckout} disabled={!pricing.paymentConfigured || checkoutBusy}>
                  {checkoutBusy ? <LoaderCircle size={16} className="loading-spinner" /> : <CreditCard size={16} />}{checkoutBusy ? "Opening secure checkout" : "Continue to Paystack"}
                </button>
              )}
              <p className="billing-secure-note"><ShieldCheck size={14} />Secure payment handled by Paystack</p>
            </motion.article>
          </div>
        </>
      )}
    </BillingLayout>
  );
}
