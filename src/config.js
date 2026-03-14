const path = require("path");

const env = process.env;

function asInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

module.exports = {
  port: asInt(env.PORT, 3000),
  logLevel: env.LOG_LEVEL || "info",
  baileysAuthDir: env.BAILEYS_AUTH_DIR
    ? path.resolve(env.BAILEYS_AUTH_DIR)
    : path.resolve("./data/baileys"),
  retryMaxAttempts: asInt(env.RETRY_MAX_ATTEMPTS, 5),
  retryBaseDelayMs: asInt(env.RETRY_BASE_DELAY_MS, 60_000),
  retryPollIntervalMs: asInt(env.RETRY_POLL_INTERVAL_MS, 5_000),
  rateLimitPerMin: asInt(env.RATE_LIMIT_PER_MIN, 10)
};
