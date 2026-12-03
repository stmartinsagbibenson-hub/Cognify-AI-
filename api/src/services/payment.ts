import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

const PAYSTACK_API = "https://api.paystack.co";

interface ProviderResult { status: boolean; data?: unknown; message?: string }
export interface PaystackSubscription {
  subscription_code?: string;
  email_token?: string;
  status?: string;
  amount?: number | string;
  next_payment_date?: string;
  expires_at?: string;
  period_end?: string;
}
export interface PaystackTransaction {
  id?: number | string;
  status?: string;
  reference?: string;
  amount?: number | string;
  currency?: string;
  paid_at?: string;
  channel?: string;
  subscription?: PaystackSubscription;
  customer?: { customer_code?: string; email?: string };
  plan?: { plan_code?: string; currency?: string };
  metadata?: unknown;
}

class PaystackProvider {
  private readonly secretKey = process.env.PAYSTACK_SECRET_KEY || "";
  private readonly mode = (process.env.PAYSTACK_MODE || "").toLowerCase();
  private readonly keyMode = this.secretKey.startsWith("sk_test_") ? "test" : this.secretKey.startsWith("sk_live_") ? "live" : "";

  get configured(): boolean {
    // This migration is explicitly being exercised in Paystack test mode only.
    return !config.isProduction && this.mode === "test" && this.keyMode === "test";
  }

  private async request<T>(path: string, body?: unknown): Promise<T> {
    if (!this.configured) throw new Error("Paystack test mode is not configured.");
    const response = await fetch(`${PAYSTACK_API}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.secretKey}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => null) as ProviderResult | null;
    if (!response.ok || result?.status !== true || result.data === undefined) {
      throw new Error("The payment provider could not complete that request.");
    }
    return result.data as T;
  }

  createMonthlyPlan(amount: number): Promise<{ plan_code?: string; amount?: number; currency?: string }> {
    return this.request("/plan", { name: "Cognify Premium Monthly", interval: "monthly", amount, currency: "NGN", send_invoices: true });
  }

  createAnnualSchoolPlan(amount: number): Promise<{ plan_code?: string; amount?: number; currency?: string }> {
    return this.request("/plan", { name: "Cognify Premium Plus Annual", description: "Annual Premium Plus subscription for schools and organisations", interval: "annually", amount, currency: "NGN", send_invoices: true });
  }

  initializeSubscription(input: { email: string; planCode: string; reference: string; callbackUrl: string; userId: string }): Promise<{ authorization_url?: string }> {
    return this.request("/transaction/initialize", {
      email: input.email,
      plan: input.planCode,
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: ["card", "bank"],
      metadata: JSON.stringify({ userId: input.userId, product: "cognify-premium-monthly", custom_filters: { recurring: true } }),
    });
  }

  initializeSchoolSubscription(input: { email: string; planCode: string; reference: string; callbackUrl: string; adminUserId: string; workspaceId: string }): Promise<{ authorization_url?: string }> {
    return this.request("/transaction/initialize", {
      email: input.email,
      plan: input.planCode,
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: ["card", "bank"],
      metadata: JSON.stringify({ userId: input.adminUserId, adminUserId: input.adminUserId, workspaceId: input.workspaceId, product: "cognify-premium-plus-annual", custom_filters: { recurring: true } }),
    });
  }

  verifyTransaction(reference: string): Promise<PaystackTransaction> {
    return this.request(`/transaction/verify/${encodeURIComponent(reference)}`);
  }

  disableSubscription(code: string, token: string): Promise<unknown> {
    return this.request("/subscription/disable", { code, token });
  }

  verifyWebhook(raw: Buffer, signature: string | undefined): boolean {
    if (!this.secretKey || typeof signature !== "string" || !/^[a-f0-9]{128}$/i.test(signature)) return false;
    const expected = createHmac("sha512", this.secretKey).update(raw).digest();
    const supplied = Buffer.from(signature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
}

export const paymentProvider = new PaystackProvider();
