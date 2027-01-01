# VaultLedger

Atomic peer-to-peer banking ledger rebuilt with **React 19 + TypeScript + Vite + Tailwind CSS v4** (`frontend/`) and **Express + TypeScript + MongoDB** (`backend/`).

## Architecture

```mermaid
flowchart LR
    User["Customer / Admin"]
    FE["Frontend (React 19 + Vite + TS)"]
    API["API (Express + TypeScript)"]
    DB[("MongoDB 7 / Atlas")]

    User --> FE --> API
    API -->|"Conditional atomic debit + rollback"| DB
```

## Key Fixes in v2.0

- Removed hardcoded database credentials from legacy `server/src/server.js`; all config is now env-driven via `MONGO_URI`.
- Replaced string-based balance comparisons and non-atomic 3-request transfers with numeric balances, single-endpoint atomic conditional debits (`balance: { $gte: amount }`), compensating refunds, and idempotency keys.
- Replaced legacy CRA v4 / React 17 setup with strict TypeScript React 19 + Vite 6 + Tailwind v4.
- Added JWT access + HTTP-only refresh rotation, Zod validation, Pino logging, Swagger UI (`/api-docs`), and `/api/health`.

## Demo Credentials

| Role | Email | Password |
| :--- | :--- | :--- |
| Customer | `customer@vaultledger.io` | `Password123!` |
| Admin | `admin@vaultledger.io` | `Password123!` |

## Local Setup

```bash
docker compose up -d mongo
cd backend && cp .env.example .env && npm install && npm run seed && npm run dev
cd ../frontend && cp .env.example .env && npm install && npm run dev
```
