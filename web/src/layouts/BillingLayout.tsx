import { motion } from "framer-motion";
import { ArrowLeft, CreditCard } from "lucide-react";
import { NavLink } from "react-router-dom";
import "../pages/Billing.css";

export function BillingLayout({ eyebrow, title, description, children }: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <motion.section className="billing-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24 }}>
      <header className="billing-heading">
        <div className="billing-heading-icon"><CreditCard size={20} /></div>
        <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>
      </header>
      <div className="billing-content">{children}</div>
      <NavLink to="/" className="billing-back"><ArrowLeft size={15} />Back to learning</NavLink>
    </motion.section>
  );
}
