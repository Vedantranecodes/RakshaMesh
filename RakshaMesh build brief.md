# RakshaMesh build brief

Build a hackathon-ready web prototype called RakshaMesh: an offline-first, privacy-preserving cyber-resilience and defence supply-chain risk platform.

## Core demo

Simulate three defence suppliers and one coordination centre. Supplier A submits a suspicious event. The app creates a redacted, signed incident capsule. Suppliers B and C are warned when they share the same vulnerable software or firmware component. The coordination centre sees a component-risk graph and can export a structured incident summary.

## Required screens

- Overview dashboard with risk score, active incidents, supplier count, component count, and recent activity.
- Supplier network view showing three suppliers and shared component relationships.
- Incident capsule detail with timeline, affected asset, indicators, redaction status, signature status, and response actions.
- Component passport showing software/firmware name, version, supplier, hash, risk, and affected organisations.
- Response playbook with evidence preservation, isolate asset, notify partner, and prepare report steps.

## Product constraints

- Defensive use only; do not include exploit or attack functionality.
- Use seeded demo data; no real classified or personal data.
- Make offline state visible in the UI with a sync queue or last-synchronised indicator.
- Use clear, professional defence-operations styling with accessible contrast.
- Keep the first version self-contained and easy to run locally.

## Suggested implementation

React + TypeScript + Tailwind or an equivalent lightweight frontend. Use local mock data first. Add an in-memory or local-storage persistence layer only if needed. Include a README with run instructions and a short demo script.
