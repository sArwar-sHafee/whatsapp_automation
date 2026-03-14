# WhatsApp Autonomous Messaging Project Instructions

## Goal
Build a Node.js service that sends event-triggered WhatsApp Business messages using the Baileys library. The system receives order events from a website (via REST API) and sends text-only messages. It runs on a VPS, stores data in PostgreSQL, logs operational activity, persists WhatsApp sessions securely, and retries failed sends.

## Core Requirements
- Runtime: Node.js (JavaScript by default unless otherwise specified).
- WhatsApp: Business account using Baileys.
- Trigger: REST API receives website order events.
- Message types: text-only.
- Deployment: VPS.
- Storage: PostgreSQL for contacts, orders, message logs, delivery status, retry state.
- Observability: application logs (structured if possible).
- Security: store session credentials securely on disk or in DB with access controls.
- Reliability: retry failed messages with backoff.

## Functional Scope
1. Accept order events via REST API.
2. Validate and normalize input payloads.
3. Persist order and message intent in PostgreSQL.
4. Send a WhatsApp text message via Baileys.
5. Record send status, timestamps, and errors.
6. Retry failed sends with a capped backoff policy.

## Non-Goals (for initial version)
- Media, buttons, list messages.
- Multi-tenant account routing.
- Full admin UI.

## Suggested Architecture
- `src/server`: HTTP API (e.g., Express/Fastify).
- `src/whatsapp`: Baileys client, session handling, send logic.
- `src/db`: PostgreSQL connection and queries.
- `src/queue`: in-process retry scheduler (or simple job table).
- `src/logging`: structured logs.

## API Contract (Draft)
- `POST /orders` creates a message send job.
- Request fields (example):
  - `order_id` (string)
  - `customer_phone` (E.164 string)
  - `customer_name` (string)
  - `order_status` (string)
  - `message` (string, optional; or derive from template)
- Response: `{ "status": "accepted", "message_id": "..." }`

## Data Model (Draft)
- `orders` table
  - `id`, `order_id`, `customer_phone`, `customer_name`, `order_status`, `created_at`
- `messages` table
  - `id`, `order_id`, `to_phone`, `body`, `status`, `attempts`, `last_error`, `created_at`, `sent_at`
- `sessions` table or encrypted local storage
  - `id`, `session_blob`, `updated_at`

## Retry Policy (Draft)
- Max attempts: 5
- Backoff: exponential (e.g., 1m, 5m, 15m, 1h, 3h)
- Mark as `failed` after max attempts.

## Logging
- Log request receipt, validation failures, send success/failure, retries, and Baileys connection events.
- Prefer JSON logs with request IDs.

## Security & Compliance
- Store session data encrypted at rest if feasible.
- Validate and sanitize inputs.
- Enforce basic rate limiting per phone and per order.
- Provide opt-out support (e.g., STOP keyword handling) in a later phase.

## Delivery Workflow
1. API receives order event.
2. Validate and store order.
3. Create message record with status `pending`.
4. WhatsApp sender attempts delivery.
5. Update status to `sent` or `failed` with error.
6. Retry scheduler picks up failed/pending jobs.

## Initial Milestones
1. Minimal Baileys connection + QR login.
2. Basic REST API with validation.
3. PostgreSQL schema and persistence.
4. Text message sending flow.
5. Retry mechanism.
6. Structured logging.

## Next Step
After confirming this instruction set, proceed to implement the project structure and baseline features.
