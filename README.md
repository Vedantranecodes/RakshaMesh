# RakshaMesh

**RakshaMesh** is a hackathon-ready, offline-first, privacy-preserving cyber-resilience and defence supply-chain risk prototype.

> **Disclaimer:** Defensive use only. All organisations, components, digests, incidents, and indicators in this prototype are **synthetic demo data** (unclassified). No exploit, attack, classified, or personal data is included.

---

## What It Demonstrates

1. **Three defence suppliers & one coordination centre**
   - **NDCCC** — National Defence Cyber Coord Centre
   - **Supplier A** — Kaveri Aero Systems (*Avionics & Flight Control*)
   - **Supplier B** — BharatPulse Electronics (*Tactical Radar & Sensors*)
   - **Supplier C** — Sahyadri Defence Works (*Armoured Mobility & Comms*)
2. **Privacy-preserving redaction & cryptographic signing**
   - Submitting a suspicious event automatically scrubs sensitive local fields (internal asset tags, private IPs, operator badge IDs, facility tags) and inline summary tokens under policy `RM-PRIV-STRICT v2.1`.
   - Capsules are signed in-browser via **Web Crypto API (`ECDSA P-256 / SHA-256`)** (with a deterministic SHA-256 fallback if `crypto.subtle` is unavailable in insecure contexts).
   - Switch the top-bar **View as** perspective between Supplier A, B, C, and Coordination Centre to prove raw internal fields remain hidden from every other organisation.
3. **Graph-driven shared-component warnings**
   - Submitting an event against a shared component (such as **AstraRTOS Bootloader v4.2.1**) automatically warns every other supplier that deploys it (Suppliers B & C), dynamically updating the risk score and blast-radius graph.
4. **Offline-first mode & sync queue**
   - Toggle **Online / Offline** in the top header to simulate air-gapped operation. All submissions, status changes, acknowledgements, and playbook steps persist in `localStorage` and queue locally until reconnected and synced.
5. **Structured incident export**
   - Export redacted **JSON**, **Markdown**, or a **Print / PDF** executive briefing directly from any Incident Capsule or Stage 4 of the Response Playbook.

---

## Required Screens Included

| Screen | Highlights |
| --- | --- |
| **Overview Dashboard** | Dynamic composite risk gauge, active incidents, supplier & component counts, partner warnings, core demo tracker, component exposure bars, recent audit activity. |
| **Supplier Network** | Interactive SVG component-risk graph linking NDCCC, Suppliers A/B/C, and 6 software/firmware passports with live blast-radius highlighting and a cross-supplier exposure matrix. |
| **Incident Capsules** | Master-detail capsule view with timeline, redacted affected asset, defensive indicators, redaction diff (originator-only raw toggle), live ECDSA signature verification & read-only tamper test, partner warnings, and exports. |
| **Component Passports** | SBOM registry (`CycloneDX 1.5` / `SPDX 2.3`) with version, origin supplier, copyable SHA-256 hash, risk factor breakdown, affected organisations, and linked capsules. |
| **Response Playbook** | Persistent 4-stage defensive workflow (*Evidence Preservation → Isolate Asset → Notify Partner → Prepare Report*) with SLAs, owner roles, operator notes, and summary export. |

---

## Run Locally

### Prerequisites
- Node.js 20+ (verified on Node v24.7.0)
- npm 10+

### Commands

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default: `http://localhost:5173`).

### Production Build & Type Check

```bash
npm run typecheck
npm run build
npm run preview
```

---

## 3-Minute Hackathon Demo Script

1. **Overview Posture (30s)**  
   Start on the **Overview Dashboard** as **Coord Centre — NDCCC**. Point out the `DEMO DATA // UNCLASSIFIED` banner, dynamic composite risk score, active incidents, 3 suppliers, 6 component passports, and the **Core Demo Scenario Tracker**.

2. **Supplier A Submits Suspicious Event (45s)**  
   Optionally toggle **Offline** in the top bar first to showcase air-gapped durability (or keep **Online** for immediate sync). Click **Submit Event**. It comes pre-loaded with the defensive **AstraRTOS Bootloader v4.2.1** checksum drift scenario from **Supplier A**. Show the **Live Redaction Preview** scrubbing `BAY-AVIONICS-07`, `10.22.4.91`, and `BADGE-KAV-1182`, and previewing automated warnings for **Supplier B** and **Supplier C**. Click **Create Redacted Capsule**.

3. **Verify Privacy Boundary & Cryptography (45s)**  
   On **Incident Capsules**, click **Verify Signature Live** (ECDSA P-256 passes) and **Test Tamper Detection** (read-only modified byte check catches tampering). Switch **View as** to **Supplier A** → click **Show Originator Raw View** to reveal internal tags, then switch to **Supplier B** or **Coord Centre** to show those values are strictly sealed. Acknowledge the warning as **Supplier B** and **Supplier C**.

4. **Component-Risk Graph & Passport (30s)**  
   Open **Supplier Network** and click **AstraRTOS Bootloader v4.2.1** to highlight its shared blast radius across all 3 suppliers. Click **Open Passport** to inspect the SBOM ID, copyable SHA-256 digest, and dynamic risk factor breakdown.

5. **Playbook & Structured Export (30s)**  
   Open **Response Playbook**, check off remaining steps, add an operator note, and click **Download JSON** or **Download Markdown** (or **Print Brief**). If you ran Step 2 offline, switch back to **Online** and click **Sync** to flush the queued operations with timestamped audit logs.

Use **Reset Seeded Demo Data** in the sidebar footer anytime to cleanly replay the demo.

---

## Tech Stack

- **React 19** + **TypeScript 5.7**
- **Vite 6** + **Tailwind CSS v4**
- **Lucide Icons** (`lucide-react`)
- **Zero external runtime APIs or CDNs** — runs 100% locally and offline-first with `localStorage` persistence and browser Web Crypto API.
