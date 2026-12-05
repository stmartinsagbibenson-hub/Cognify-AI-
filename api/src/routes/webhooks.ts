import { createHash } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { db } from "../database.js";
import { paymentProvider } from "../services/payment.js";
import { processPendingPaystackWebhooks } from "./billing.js";

const scheduledWork = new Set<Promise<void>>();

declare module "fastify" {
  interface FastifyRequest { paystackRawBody?: Buffer }
}

export const paystackWebhookRoutes = async (app: FastifyInstance): Promise<void> => {
  app.addHook("onClose", async () => {
    await Promise.all([...scheduledWork]);
  });

  app.addHook("preParsing", (request, _reply, payload, done) => {
    const pathname = request.url.split("?")[0];
    if (pathname !== "/api/paystack/webhook") return done(null, payload);
    const chunks: Buffer[] = [];
    const rawTap = new Transform({
      transform(chunk: Buffer | string, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback(null, chunk);
      },
      flush(callback) {
        request.paystackRawBody = Buffer.concat(chunks);
        callback();
      },
    });
    (payload as Readable).pipe(rawTap);
    done(null, rawTap);
  });

  app.post("/api/paystack/webhook", { bodyLimit: 1_048_576 }, async (request, reply) => {
    if (!paymentProvider.configured) return reply.code(503).send({ error: "Paystack webhook is not configured for this environment." });
    const raw = request.paystackRawBody;
    if (!raw?.length) return reply.code(413).send({ error: "Webhook payload is empty or too large." });
    const suppliedSignature = request.headers["paystack-signature"];
    const legacySignature = request.headers["x-paystack-signature"];
    if (!paymentProvider.verifyWebhook(
      raw,
      Array.isArray(suppliedSignature) ? suppliedSignature[0] : suppliedSignature,
      Array.isArray(legacySignature) ? legacySignature[0] : legacySignature,
    )) {
      return reply.code(401).send({ error: "Invalid payment webhook signature." });
    }
    const event = request.body as { event?: unknown } | null;
    if (!event || typeof event !== "object" || typeof event.event !== "string" || !event.event.trim()) {
      return reply.code(400).send({ error: "Unknown webhook event." });
    }
    const eventKey = createHash("sha256").update(raw).digest("hex");
    const now = new Date().toISOString();
    const payloadJson = raw.toString("utf8");
    db.prepare(`INSERT OR IGNORE INTO webhook_events(event_key,event_type,status,received_at,payload_json)
      VALUES(?,?,'pending',?,?)`).run(eventKey, event.event, now, payloadJson);
    db.prepare("UPDATE webhook_events SET payload_json=COALESCE(payload_json,?) WHERE event_key=?").run(payloadJson, eventKey);
    reply.header("Cache-Control", "no-store").type("text/plain; charset=utf-8");
    const response = reply.send("ok");
    let complete!: () => void;
    const work = new Promise<void>((resolve) => { complete = resolve; });
    scheduledWork.add(work);
    setImmediate(() => {
      void processPendingPaystackWebhooks().catch(() => undefined).then(() => {
        scheduledWork.delete(work);
        complete();
      });
    });
    return response;
  });
};
