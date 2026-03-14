require("dotenv").config();

const fastify = require("fastify");
const config = require("./config");
const logger = require("./logger");
const db = require("./db");
const { initWhatsApp, sendText } = require("./whatsapp");
const { startRetryWorker } = require("./retry");

const app = fastify({ logger: false });

const rateBuckets = new Map();

function rateLimitOk(phone) {
  const key = String(phone);
  const now = Date.now();
  const windowMs = 60_000;
  const limit = config.rateLimitPerMin;

  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return entry.count <= limit;
}

function buildDefaultMessage({ order_id, customer_name, order_status }) {
  const name = customer_name ? ` ${customer_name}` : "";
  const status = order_status ? ` (status: ${order_status})` : "";
  return `Hello${name}, your order ${order_id}${status}.`;
}

app.get("/health", async () => ({ status: "ok" }));

app.post("/orders", async (request, reply) => {
  const {
    order_id,
    customer_phone,
    customer_name,
    order_status,
    message
  } = request.body || {};

  if (!order_id || !customer_phone) {
    return reply.code(400).send({ error: "order_id and customer_phone required" });
  }

  if (!rateLimitOk(customer_phone)) {
    return reply.code(429).send({ error: "rate limit exceeded" });
  }

  const body = message || buildDefaultMessage({
    order_id,
    customer_name,
    order_status
  });

  try {
    await db.upsertOrder({
      order_id,
      customer_phone,
      customer_name: customer_name || "",
      order_status: order_status || ""
    });

    const messageId = await db.enqueueMessage({
      order_id,
      to_phone: customer_phone,
      body
    });

    logger.info({ orderId: order_id, messageId }, "Queued message");
    return reply.code(202).send({ status: "accepted", message_id: messageId });
  } catch (err) {
    logger.error({ err }, "Failed to enqueue message");
    return reply.code(500).send({ error: "internal error" });
  }
});

async function start() {
  await initWhatsApp();
  startRetryWorker(db, sendText);

  await app.listen({ port: config.port, host: "0.0.0.0" });
  logger.info({ port: config.port }, "Server started");
}

start().catch((err) => {
  logger.error({ err }, "Startup failed");
  process.exit(1);
});
