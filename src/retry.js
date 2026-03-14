const config = require("./config");
const logger = require("./logger");

function computeBackoffMs(attempt) {
  const base = config.retryBaseDelayMs;
  const multiplier = Math.min(Math.pow(3, attempt - 1), 60);
  return base * multiplier;
}

async function processBatch(db, sendText) {
  const now = new Date();
  const rows = await db.getDueMessages(10, now);

  if (rows.length === 0) {
    return 0;
  }

  for (const row of rows) {
    const attempt = row.attempts + 1;
    try {
      await sendText(row.to_phone, row.body);
      await db.updateMessageSent(row.id, attempt);
      logger.info({ messageId: row.id, orderId: row.order_id }, "Message sent");
    } catch (err) {
      const isFinal = attempt >= config.retryMaxAttempts;
      const nextAttemptAt = new Date(Date.now() + computeBackoffMs(attempt));
      await db.updateMessageFailed(
        row.id,
        isFinal ? "failed" : "retry",
        attempt,
        String(err && err.message ? err.message : err),
        nextAttemptAt
      );
      logger.warn(
        { messageId: row.id, orderId: row.order_id, err },
        "Message send failed"
      );
    }
  }

  return rows.length;
}

function startRetryWorker(db, sendText) {
  const interval = setInterval(async () => {
    try {
      await processBatch(db, sendText);
    } catch (err) {
      logger.error({ err }, "Retry worker error");
    }
  }, config.retryPollIntervalMs);

  return () => clearInterval(interval);
}

module.exports = {
  startRetryWorker
};
