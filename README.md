# RakshaMesh

**RakshaMesh** is a hackathon-ready, offline-first, privacy-preserving cyber-resilience and defence supply-chain risk prototype.

> **Disclaimer:** Defensive use only. All organisations, components, digests, incidents, alerts, and sync events in this prototype are **synthetic demo data** (unclassified). No exploit, attack, classified, or personal data is included.

---

## Core Capabilities

1. **Three defence suppliers & one coordination centre**
   - **NDCCC** — National Defence Cyber Coord Centre
   - **Supplier A** — Kaveri Aero Systems (*Avionics & Flight Control*)
   - **Supplier B** — BharatPulse Electronics (*Tactical Radar & Sensors*)
   - **Supplier C** — Sahyadri Defence Works (*Armoured Mobility & Comms*)
2. **Privacy-preserving redaction & cryptographic signing**
   - Submitting a suspicious event scrubs sensitive local fields (internal asset tag, management IP, operator badge ID, facility tag) and inline tokens (IPv4/IPv6, internal hostnames `.internal`/`.local`/`.lan`, emails, phone numbers, bearer/secret tokens, file paths, badge/facility tags) under policy `RM-PRIV-STRICT v2.1`.
   - Redaction applies to **title**, **summary**, and **indicator notes**, and exports run an automated **zero-leakage check** before audit logging.
   - Capsules are signed in-browser via **Web Crypto API (`ECDSA P-256 / SHA-256`)** using **non-extractable in-memory private keys** (`extractable: false`, never persisted to `localStorage`), with only public JWKs attached to signed envelopes for live verification and tamper detection.
   - Switch **View as** between Supplier A, B, C, and Coord Centre to verify originator raw values stay sealed from every other organisation.
3. **Graph-driven shared-component alerts**
   - Reporting an anomaly on a shared component (such as **AstraRTOS Bootloader v4.2.1**) automatically alerts every other supplier deploying it (Suppliers B & C), dynamically updating the risk score, component exposure bars, and SVG blast-radius graph.
4. **Offline-first sync states (`Synchronised`, `Pending`, `Failed`)**
   - Toggle **Online / Offline** in the top header to simulate air-gapped operation.
   - Seeded demo state already includes examples of all three sync states: `Synchronised` (`INC-2026-0142`, `INC-2026-0139`), `Pending` (`INC-2026-0141`), and `Failed` (`INC-2026-0140`).
   - Open the **Sync Outbox Drawer** to retry failed deliveries, simulate an HTTP 503 relay outage, flush pending items, or discard individual outbox entries.
5. **Structured incident export**
   - Export redacted, leakage-checked **JSON**, **Markdown**, or a **Print / PDF** executive briefing from any Incident Capsule or Stage 4 of the Response Playbook.

---

## Required Screens

| Screen | Highlights |
| --- | --- |
| **Overview Dashboard** | Dynamic composite risk gauge, active incidents, supplier & component counts, partner alerts, offline-first sync health strip (`Synchronised / Pending / Failed`), core demo tracker, exposure bars, and recent activity feed. |
| **Supplier Network** | Keyboard-accessible interactive SVG component-risk graph linking NDCCC, Suppliers A/B/C, and 7 software/firmware passports with live blast-radius highlighting, shared-only filter, node inspector, and exposure matrix. |
| **Incident Capsules** | Master-detail capsule list with search, severity/status/sync filters, clear-filter empty states, timeline, redacted asset, indicators, originator raw toggle, live ECDSA verification & tamper test, partner acknowledgements, and exports. |
| **Component Passports** | SBOM registry (`CycloneDX 1.5` / `SPDX 2.3`) with version, origin supplier, copyable SHA-256 hash (with toast feedback), dynamic risk factor breakdown, affected organisations, linked capsules, and filter empty states. |
| **Response Playbook** | Persistent 4-stage defensive workflow (*Evidence Preservation → Isolate Asset → Notify Partner → Prepare Report*) with SLAs, owner roles, clearable operator notes, and leakage-checked summary export. |

---

## Setup & Local Commands

### Prerequisites
- Node.js 20+ (verified on Node v24.7.0)
- npm 10+

### Run Development Server

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default: `http://localhost:5173`).

### Checks & Production Build

```bash
npm run typecheck
npm run build
npm run preview
npm audit
```

---

## Five-Minute Hackathon Demo Script

### Minute 0:00–1:00 — Command Overview & Offline Readiness
1. Start on **Overview** as **Coord Centre — NDCCC**. Point out the `DEMO DATA // UNCLASSIFIED` classification bar, dynamic risk score gauge, **3 suppliers**, **7 component passports**, **4 seeded incident capsules**, and the **Offline-First Sync State** strip showing **`Synchronised`**, **`Pending`**, and **`Failed`** counts right out of the box.
2. Note the **Core Demo Scenario Tracker** card highlighting the 4 steps of the end-to-end story.

### Minute 1:00–2:15 — Supplier A Submits Suspicious Event (Offline + Redaction)
1. Click **Online** in the top header to switch into **Offline** (air-gapped) mode. Notice the amber indicator and toast confirmation.
2. Click **Submit Event**. It opens pre-loaded with the defensive **AstraRTOS Bootloader v4.2.1** checksum drift scenario from **Supplier A**.
3. Highlight the **Live Redaction Preview** scrubbing `BAY-AVIONICS-07`, `10.22.4.91`, `fcu-07.kav.internal`, and `BADGE-KAV-1182` into `[REDACTED-...]` tokens—and point out the **Automated Blast-Radius Alerts** panel predicting warnings for **Supplier B** and **Supplier C**.
4. Mention that signing uses a non-extractable in-memory **ECDSA P-256** key (never saved to disk). Click **Create & Queue Capsule**.

### Minute 2:15–3:15 — Verify Capsule, Privacy Boundary & Alerts
1. You land on **Incident Capsules** (`INC-2026-0143`) with **`Pending Sync`** status and **2 partner alerts** (Supplier B and Supplier C).
2. Click **Verify Signature Live** (passes cryptographically via Web Crypto API), then click **Test Tamper Detection** (proves altering one byte invalidates the digest without modifying the stored capsule).
3. Switch **View as** to **Supplier A — SUP-A** and click **Show Originator Raw View** to reveal internal tags. Now switch to **Supplier B — SUP-B**: raw values automatically reseal (`Raw values sealed`), and Supplier B can click **Acknowledge as Supplier B** (watch the toast & timeline update).

### Minute 3:15–4:00 — Component-Risk Graph & Passport
1. Open **Supplier Network** and select **AstraRTOS Bootloader v4.2.1** (try clicking or keyboard `Tab` + `Enter`). Show how edges light up across **all 3 suppliers**, pulsing alerts draw attention to impacted nodes, and the **Shared Component Exposure Matrix** updates live.
2. Click **Open Passport** to inspect the CycloneDX SBOM ID, copyable **SHA-256 golden hash**, transparent risk score factors, affected organisations, and linked capsules.

### Minute 4:00–5:00 — Sync Failure Recovery, Playbook & Export
1. Open the **Sync Queue** drawer (top bar pill). Switch back to **Online**, turn on **Simulate relay outage (HTTP 503)**, and click **Sync Queue Now** to show **`Failed`** state handling with error message and retry count.
2. Turn off **Simulate relay outage** and click **Retry** / **Sync Queue Now** — watch all pending and failed entries reconcile cleanly to **`Synchronised`**.
3. Open **Response Playbook** for `INC-2026-0143`, check off remaining actions, add an operator note, and click **Download JSON** or **Download Markdown** (or **Print Brief**). Confirm the automated leakage-check toast reports zero sensitive leakage and all 4 steps of the **Core Demo Scenario Tracker** show complete.

Use **Reset Seeded Demo Data** in the sidebar footer anytime (guarded by a confirmation dialog) to cleanly replay the demo.

---

## Security & Prototype Scope Notes

- **Hardened client hygiene:** Content Security Policy meta tag in `index.html`, non-extractable in-memory ECDSA private keys, automated inline redaction on title/summary/indicator notes, Markdown HTML-angle neutralization, and export leakage verification.
- **Simulated demo components (not production):** This prototype runs purely in the browser using `localStorage` persistence and seeded unclassified data. There is no real backend database, server-enforced auth/RBAC, real multi-node network transport, hardware HSM, or trained ML anomaly model.
- **Demo privacy note:** Originator raw values (`originalValue`) are kept in client `localStorage` strictly so a single browser demo can switch between `Supplier A/B/C` and `Coord Centre`; production deployments store raw fields only inside each originator's isolated backend/enclave.

---

## Tech Stack

- **React 19** + **TypeScript 5.7**
- **Vite 6** + **Tailwind CSS v4**
- **Lucide Icons** (`lucide-react`)
- **Zero external runtime APIs or CDNs** — 100% offline-first
