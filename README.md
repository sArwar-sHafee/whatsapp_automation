# WhatsApp Automation (Baileys)

Event-triggered WhatsApp messaging with a simple HTTP API and CSV-backed storage.

## Requirements

- Node.js 18+

## Setup

```bash
npm install
```

Create `.env` from `.env.example` and adjust as needed.

## Run

```bash
npm run dev
```

When the app starts, a QR code is printed in the terminal. Scan it with WhatsApp to authenticate.

## API

### Health

```bash
GET /health
```

### Create/Update Order + Send Message

```bash
POST /orders
Content-Type: application/json

{
  "order_id": "123",
  "customer_phone": "+8801XXXXXXXXX",
  "customer_name": "shafee",
  "order_status": "confirmed",
  "message": "Your order is confirmed. Track: https://example.com/track/123"
}
```

If `message` is not provided, a default message is generated.

## Data Storage

CSV files are stored in:

- `data/orders.csv`
- `data/messages.csv`

These are created automatically if they do not exist.
