# RakshaMesh

**RakshaMesh** is a hackathon-ready, offline-first, privacy-preserving cyber-resilience and defence supply-chain risk platform powered by a hardened **Node 24 + SQLite + Web/Node Crypto** backend and a **React 19 + TypeScript + Tailwind CSS v4** frontend.

> **Disclaimer:** Defensive use only. All organisations, components, digests, incidents, alerts, passcodes, and sync events are **synthetic demo data** (unclassified). No exploit, attack, classified, or personal data is included.

---

## Hardened Security Controls Implemented

1. **Zero raw data in browser `localStorage` (AES-256-GCM Server Enclave Vault)**
   - Unredacted fields (`originalValue`, `affectedAssetInternal`) are never included in shared API payloads or written to browser storage.
   - They live solely in the SQLite `enclave_vault` table encrypted with **AES-256-GCM** using a server-derived subkey (`data/.server-key`, gitignored).
2. **Server-enforced Auth, RBAC & Per-Recipient ECDH Envelopes**
   - Salted `scrypt` password hashing + `timingSafeEqual` verification + opaque `HttpOnly; SameSite=Strict` session cookies (with login rate limiting and `Origin` CSRF validation).
   - `GET /api/incidents/:id/raw` enforces originator-only RBAC (`HTTP 403` for peers & Coordination Centre).
   - Every capsule seals individual **ECDH-P256 + HKDF-SHA256 + AES-256-GCM** envelopes for authorised recipients only (`POST /api/incidents/:id/decrypt-envelope`). Unrelated suppliers receive `HTTP 403`.
3. **Real Persistent Backend, Anomaly Scorer & SBOM Ingestion**
   - Built-in `node:sqlite` (WAL mode) persists orgs, users, sessions, components, capsules, vault, envelopes, sync outbox, and audit activity.
   - **Statistical Z-Score Anomaly Scorer** (`server/anomaly.mjs`) transparently computes per-feature drift contributions against baseline telemetry profiles.
   - **CycloneDX 1.5 / SPDX 2.3 JSON SBOM Importer** (`POST /api/components/import-sbom`) with 512 KB size limit, schema validation, and prototype-pollution rejection.
   - **Real HTTP `503` relay outage toggle** (`POST /api/relay/outage` + `POST /api/sync`) demonstrating `Pending`, `Failed`, `Retry`, and `Synchronised` states against the server.
4. **Strict HTTP Content Security Policy (Zero `'unsafe-inline'`)**
   - Production responses from `server/index.mjs` send `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `COOP`, `CORP`, and `Permissions-Policy`.
   - Zero inline CSS `style={...}` attributes anywhere in `src/` (gauges and progress bars use pure SVG).
5. **Hybrid Redaction + Heuristic Prose Scanner + Mandatory Human Review Gate**
   - Strict allowlist field extraction drops unknown keys before storage/export.
   - Deterministic regex + exact-secret + custom blocklist scrubbing applies to title, summary, and indicator notes.
   - Heuristic scanner flags potential codenames, personal names, unlisted uppercase identifiers, long numeric IDs, and high-entropy tokens—and both UI and server (`HTTP 422`) block submission until a human confirms review.

---

## Unclassified Demo Credentials

| Organisation | Code | Role | Demo Passcode |
| --- | --- | --- | --- |
| National Defence Cyber Coord Centre | `NDCCC` | Coordination Centre | `raksha-demo-cc` |
| Kaveri Aero Systems (Supplier A) | `SUP-A` | Supplier | `raksha-demo-a` |
| BharatPulse Electronics (Supplier B) | `SUP-B` | Supplier | `raksha-demo-b` |
| Sahyadri Defence Works (Supplier C) | `SUP-C` | Supplier | `raksha-demo-c` |

---

## Setup & Run Locally

### Prerequisites
- Node.js 22.5+ / 24+ (verified on Node v24.7.0 — uses built-in `node:sqlite`)
- npm 10+

### Recommended Production-Mode Run (Strict CSP + API + UI on one port)

```bash
npm install
npm run start
```

Open **http://127.0.0.1:4173/**.

### Development Mode (Two terminals, Vite HMR proxying `/api` to backend)

```bash
# Terminal 1 — Backend API (SQLite + Vault + Auth)
npm run server

# Terminal 2 — Vite Dev Server (proxies /api -> 127.0.0.1:4173)
npm run dev
```

### Verification Commands

```bash
npm run typecheck
npm run build
npm audit
```

---

## Deploy on Render (Free HTTPS Link)

This repository includes [Dockerfile](Dockerfile) (`node:24-slim`), [.dockerignore](.dockerignore), and [render.yaml](render.yaml) (Render Blueprint) pre-configured with `HOST=0.0.0.0`, an auto-generated `RAKSHAMESH_MASTER_KEY`, reverse-proxy HTTPS (`Secure` cookies + `HSTS`), and `/api/live` container health checks (so simulating an HTTP `503` relay outage won't restart the container).

1. Sign in at [https://dashboard.render.com](https://dashboard.render.com) and connect your GitHub account.
2. Click **New + → Blueprint**, select **`Vedantranecodes/RakshaMesh`**, and click **Apply**.
3. Wait ~2–3 minutes for the Docker build to finish, then open the `https://rakshamesh.onrender.com` URL Render assigns.

> **Free-tier note:** Render's free plan sleeps after idle periods (~30–60s cold start) and uses ephemeral storage, so SQLite cleanly re-seeds demo data on restart/redeploy. To persist submitted capsules across restarts, upgrade to a paid plan and mount a Persistent Disk at `/app/data`.

---

## Five-Minute Hackathon Demo Script

1. **Sign In & Posture (0:00–1:00):** Open `http://127.0.0.1:4173/` and sign in as **Coord Centre (`NDCCC`)**. Highlight the `Hardened` badge strip, risk gauge, **3 suppliers**, **7 components**, **4 capsules**, and **Sync State** counters (`Synced`, `Pending`, `Failed`).
2. **Switch to Supplier A & Submit Event (1:00–2:30):** Click **Coord Centre** in the top header → sign in as **Supplier A (`SUP-A`)**. Toggle **Offline**, open **Submit Event** (pre-loaded with **AstraRTOS Bootloader v4.2.1**), show the **Hybrid Privacy Preview**, add a custom blocklist word if desired, confirm the **Heuristic Prose Scanner** gate, and click **Create & Queue Capsule**.
3. **RBAC Enclave Vault & ECDH Envelope (2:30–3:30):** On the new capsule (`INC-2026-0143`), click **Verify Signature**, **Tamper Test**, **Decrypt My Envelope**, and **Request Raw Vault (API)** (Supplier A sees decrypted enclave fields). Now switch session to **Supplier B (`SUP-B`)**: clicking **Request Raw Vault (API)** returns **`HTTP 403`** RBAC denial, while **Decrypt My Envelope** succeeds because Supplier B shares AstraRTOS! Acknowledge Supplier B's alert.
4. **Risk Graph, Anomaly Score & SBOM Upload (3:30–4:15):** Show the **Statistical Anomaly Analysis** z-scores, inspect the **Supplier Network** blast-radius graph, open **Component Passports**, and click **Import SBOM JSON → Load sample CycloneDX 1.5 → Import into Registry**.
5. **Real HTTP 503 Sync Recovery, Playbook & Export (4:15–5:00):** Switch back to **Online**, open **Sync Outbox**, enable **Simulate relay outage (HTTP 503)**, click **Sync Queue Now** (real HTTP 503!), then turn it off and click **Retry Failed** to reconcile cleanly to SQLite. Open **Response Playbook**, export **JSON / Markdown / Print**, and show the zero-leakage confirmation toast.
