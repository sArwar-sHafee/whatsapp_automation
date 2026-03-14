const fs = require("fs/promises");
const path = require("path");

const dataDir = path.resolve("./data");
const ordersFile = path.join(dataDir, "orders.csv");
const messagesFile = path.join(dataDir, "messages.csv");

let lock = Promise.resolve();

function withLock(fn) {
  const next = lock.then(fn, fn);
  lock = next.catch(() => {});
  return next;
}

function csvEscape(value) {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvLine(values) {
  return values.map(csvEscape).join(",") + "\n";
}

function parseCsv(content) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }

  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

async function ensureFile(filePath, headerLine) {
  await fs.mkdir(dataDir, { recursive: true });
  try {
    await fs.access(filePath);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      await fs.writeFile(filePath, headerLine, "utf8");
    } else {
      throw err;
    }
  }
}

async function readCsv(filePath) {
  const content = await fs.readFile(filePath, "utf8");
  const rows = parseCsv(content);
  if (!rows.length) {
    return { headers: [], rows: [] };
  }
  const headers = rows[0];
  const data = rows.slice(1).filter((row) => row.length && row.some((v) => v !== ""));
  return { headers, rows: data };
}

async function writeCsv(filePath, headers, rows) {
  const tmp = `${filePath}.tmp`;
  let out = csvLine(headers);
  for (const row of rows) {
    out += csvLine(headers.map((h) => (row[h] === undefined ? "" : row[h])));
  }
  await fs.writeFile(tmp, out, "utf8");
  await fs.rename(tmp, filePath);
}

async function init() {
  await ensureFile(
    ordersFile,
    csvLine([
      "order_id",
      "customer_phone",
      "customer_name",
      "order_status",
      "updated_at"
    ])
  );
  await ensureFile(
    messagesFile,
    csvLine([
      "id",
      "order_id",
      "to_phone",
      "body",
      "status",
      "attempts",
      "next_attempt_at",
      "created_at",
      "sent_at",
      "last_error"
    ])
  );
}

async function upsertOrder(order) {
  await init();
  return withLock(async () => {
    const { headers, rows } = await readCsv(ordersFile);
    const index = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});
    const now = new Date().toISOString();
    const existingIndex = rows.findIndex(
      (row) => row[index.order_id] === String(order.order_id)
    );
    const record = {
      order_id: String(order.order_id),
      customer_phone: String(order.customer_phone),
      customer_name: order.customer_name ? String(order.customer_name) : "",
      order_status: order.order_status ? String(order.order_status) : "",
      updated_at: now
    };
    const mapped = headers.map((h) => record[h] || "");
    if (existingIndex >= 0) {
      rows[existingIndex] = mapped;
    } else {
      rows.push(mapped);
    }
    const rowObjects = rows.map((row) =>
      headers.reduce((acc, header, idx) => {
        acc[header] = row[idx] || "";
        return acc;
      }, {})
    );
    await writeCsv(ordersFile, headers, rowObjects);
  });
}

async function enqueueMessage(message) {
  await init();
  return withLock(async () => {
    const { headers, rows } = await readCsv(messagesFile);
    const index = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});
    let maxId = 0;
    for (const row of rows) {
      const id = Number.parseInt(row[index.id], 10);
      if (Number.isFinite(id)) {
        maxId = Math.max(maxId, id);
      }
    }
    const id = maxId + 1;
    const now = new Date().toISOString();
    const record = {
      id: String(id),
      order_id: String(message.order_id),
      to_phone: String(message.to_phone),
      body: String(message.body),
      status: "pending",
      attempts: "0",
      next_attempt_at: now,
      created_at: now,
      sent_at: "",
      last_error: ""
    };
    rows.push(headers.map((h) => record[h] || ""));
    const rowObjects = rows.map((row) =>
      headers.reduce((acc, header, idx) => {
        acc[header] = row[idx] || "";
        return acc;
      }, {})
    );
    await writeCsv(messagesFile, headers, rowObjects);
    return id;
  });
}

async function getDueMessages(limit, now) {
  await init();
  return withLock(async () => {
    const { headers, rows } = await readCsv(messagesFile);
    const index = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});
    const due = rows
      .map((row) => ({
        id: Number.parseInt(row[index.id], 10),
        order_id: row[index.order_id],
        to_phone: row[index.to_phone],
        body: row[index.body],
        status: row[index.status],
        attempts: Number.parseInt(row[index.attempts], 10) || 0,
        next_attempt_at: row[index.next_attempt_at]
      }))
      .filter((row) => {
        if (!row.next_attempt_at) {
          return false;
        }
        const next = new Date(row.next_attempt_at);
        return (
          (row.status === "pending" || row.status === "retry") &&
          Number.isFinite(next.getTime()) &&
          next <= now
        );
      })
      .sort((a, b) => {
        const aTime = new Date(a.next_attempt_at).getTime();
        const bTime = new Date(b.next_attempt_at).getTime();
        return aTime - bTime;
      })
      .slice(0, limit);
    return due;
  });
}

async function updateMessageSent(id, attempt) {
  await init();
  return withLock(async () => {
    const { headers, rows } = await readCsv(messagesFile);
    const index = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});
    const target = rows.find((row) => Number.parseInt(row[index.id], 10) === id);
    if (!target) {
      return;
    }
    target[index.status] = "sent";
    target[index.sent_at] = new Date().toISOString();
    target[index.attempts] = String(attempt);
    target[index.last_error] = "";
    const rowObjects = rows.map((row) =>
      headers.reduce((acc, header, idx) => {
        acc[header] = row[idx] || "";
        return acc;
      }, {})
    );
    await writeCsv(messagesFile, headers, rowObjects);
  });
}

async function updateMessageFailed(id, status, attempt, lastError, nextAttemptAt) {
  await init();
  return withLock(async () => {
    const { headers, rows } = await readCsv(messagesFile);
    const index = headers.reduce((acc, header, idx) => {
      acc[header] = idx;
      return acc;
    }, {});
    const target = rows.find((row) => Number.parseInt(row[index.id], 10) === id);
    if (!target) {
      return;
    }
    target[index.status] = status;
    target[index.attempts] = String(attempt);
    target[index.last_error] = lastError ? String(lastError) : "";
    target[index.next_attempt_at] = nextAttemptAt
      ? new Date(nextAttemptAt).toISOString()
      : "";
    const rowObjects = rows.map((row) =>
      headers.reduce((acc, header, idx) => {
        acc[header] = row[idx] || "";
        return acc;
      }, {})
    );
    await writeCsv(messagesFile, headers, rowObjects);
  });
}

module.exports = {
  upsertOrder,
  enqueueMessage,
  getDueMessages,
  updateMessageSent,
  updateMessageFailed
};
