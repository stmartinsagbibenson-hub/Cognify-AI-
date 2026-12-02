export function isPhoneSignInConfigured(): boolean {
  const provider = (process.env.SMS_PROVIDER || "").toLowerCase();
  if (provider === "termii") return Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID);
  return provider === "console" && process.env.NODE_ENV !== "production";
}

export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let value = input.replace(/[\s\-().]/g, "");
  if (/^0\d{10}$/.test(value)) value = `+234${value.slice(1)}`;
  else if (/^234\d{10}$/.test(value)) value = `+${value}`;
  else if (/^[789]\d{9}$/.test(value)) value = `+234${value}`;
  return /^\+[1-9]\d{9,14}$/.test(value) ? value : null;
}

export async function sendSms(to: string, text: string): Promise<void> {
  const provider = (process.env.SMS_PROVIDER || "").toLowerCase();
  if (provider === "termii") {
    const response = await fetch(`${process.env.TERMII_BASE_URL || "https://api.ng.termii.com"}/api/sms/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: to.slice(1),
        from: process.env.TERMII_SENDER_ID,
        sms: text,
        type: "plain",
        channel: process.env.TERMII_CHANNEL || "generic",
        api_key: process.env.TERMII_API_KEY,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`SMS provider rejected the message (HTTP ${response.status}).`);
    return;
  }
  if (provider === "console" && process.env.NODE_ENV !== "production") {
    console.log(`[TEST SMS] To ${to}: ${text}`);
    return;
  }
  throw new Error("SMS provider not configured.");
}
