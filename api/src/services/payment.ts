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
  createdAt?: string;
  customer?: { id?: number | string; customer_code?: string };
  plan?: { plan_code?: string; amount?: number | string; currency?: string };
}
export interface PaystackPlan {
  plan_code?: string;
  amount?: number | string;
  currency?: string;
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
  customer?: { id?: number | string; customer_code?: string; email?: string };
  plan?: { plan_code?: string; amount?: number | string; currency?: string };
  metadata?: unknown;
}

class PaystackProvider {
  private readonly secretKey = process.env.PAYSTACK_SECRET_KEY || "";
  private readonly webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET || "";
  private readonly configuredMode = (process.env.PAYSTACK_MODE || "").trim().toLowerCase();
  private readonly keyMode = this.secretKey.startsWith("sk_test_") ? "test" : this.secretKey.startsWith("sk_live_") ? "live" : "";

  get mode(): "test" | "live" | null {
    if (this.configuredMode !== this.keyMode) return null;
    if (config.isProduction && this.configuredMode !== "live") return null;
    if (!config.isProduction && this.configuredMode !== "test") return null;
    return this.configuredMode === "live" || this.configuredMode === "test" ? this.configuredMode : null;
  }

  get configured(): boolean {
    // The API secret can verify Paystack's legacy X-Paystack-Signature. The
    // separate signing secret is only required after switching to restricted
    // API keys, which this adapter does not accept.
    return this.mode !== null;
  }

  private async request<T>(path: string, body?: unknown): Promise<T> {
    if (!this.configured) throw new Error("Paystack is not configured for this environment.");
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

  getPlan(code: string): Promise<PaystackPlan> {
    return this.request(`/plan/${encodeURIComponent(code)}`);
  }

  listSubscriptions(customerId: number | string): Promise<PaystackSubscription[]> {
    const query = new URLSearchParams({ customer: String(customerId), perPage: "100" });
    return this.request(`/subscription?${query.toString()}`);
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

  private verifyLegacyWebhook(raw: Buffer, signature: string | undefined): boolean {
    if (!this.secretKey || typeof signature !== "string" || !/^[a-f0-9]{128}$/i.test(signature)) return false;
    const expected = createHmac("sha512", this.secretKey).update(raw).digest();
    const supplied = Buffer.from(signature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  verifyWebhook(raw: Buffer, signature: string | undefined, legacySignature?: string): boolean {
    if (this.webhookSecret && typeof signature === "string") {
      const fields = signature.split(",");
      const timestampField = fields.find((field) => field.trim().startsWith("t="))?.trim();
      const timestamp = timestampField?.slice(2) || "";
      const timestampSeconds = Number(timestamp);
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (/^\d{1,12}$/.test(timestamp) && Number.isSafeInteger(timestampSeconds)
        && Math.abs(nowSeconds - timestampSeconds) <= 300) {
        const expected = createHmac("sha512", this.webhookSecret).update(timestamp).update(".").update(raw).digest();
        const matches = fields.filter((field) => field.trim().startsWith("v1=")).some((field) => {
          const value = field.trim().slice(3);
          const separator = value.indexOf(":");
          if (separator <= 0 || !value.slice(0, separator).startsWith("whk_")) return false;
          const hex = value.slice(separator + 1);
          if (!/^[a-f0-9]{128}$/i.test(hex)) return false;
          const supplied = Buffer.from(hex, "hex");
          return supplied.length === expected.length && timingSafeEqual(expected, supplied);
        });
        if (matches) return true;
      }
    }
    return this.verifyLegacyWebhook(raw, legacySignature);
  }
}

export const paymentProvider = new PaystackProvider();
