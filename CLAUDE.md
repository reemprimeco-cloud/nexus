# NEXUS — Project Rules for Claude Code

## What this is
Offline-first PWA: pipeline corrosion early-warning system for KGOC (Wafra onshore / Khafji offshore, sour heavy crude). Bilingual Arabic-RTL / English. Hackathon MVP.

## Hard rules
- **Exactly 3 features.** Monitoring engine (internal+external), early-warning alerts, inhibitor dosing calculator. GPS, SOS, dashboard, reports, and AI are SUPPORTING capabilities — never described or built as additional features.
- **AI never calculates.** All corrosion math lives in `lib/corrosion.ts` (pure, typed, unit-tested). The AI analyst only explains computed numbers and recommends actions. Compute-then-explain. No LLM-produced numbers ever reach the UI.
- **Offline-first.** Core app (readings, calcs, dosing, alerts, PDF export) must work with no network. Only the AI explanation and backend email require connectivity, and must degrade gracefully (rule-based fallback / queue on sync).
- **MVP vs Phase 2.** MVP = fully on-device (IndexedDB/Dexie), client-side PDF, rule-based + single-call LLM explanation. Phase 2 = Node/Postgres backend, server-side auto-email (Resend), scheduled weekly reports, RAG store, trained prediction model. Do not build Phase 2 now.
- **Honesty.** Satellite SOS and auto-email are stubbed/simulated in the PWA; never present a stub as a working real channel in code comments or UI copy.

## Engineering standards to follow (for correctness)
- Corrosion rate per API 570: LT=(t_initial−t_actual)/yrs, ST=(t_prev−t_actual)/yrs, use the worst. Remaining life=(t_actual−t_min)/rate. Next inspection = min(half remaining life, class max).
- t-min via Barlow: t_min = P·D/(2·S).
- Dosing: L/day = Q(L/day) × ppm / 1e6 / activeFraction.
- Inhibitor availability: CR_eff = ICR·A + UCR·(1−A).
- Severity bands (mm/yr), configurable: ≤0.1 low · 0.1–0.5 moderate · 0.5–1.0 high · >1.0 severe.
- Damage mechanisms named per API RP 571. Report severity tiers modeled on 49 CFR 192.933 (configurable; KGOC sets its own).

## Code quality
TypeScript strict, no `any`. Repository pattern over Dexie so a real API can replace it. Accessible, responsive to 360px, RTL-correct, dark-mode-correct. Pure corrosion math has Vitest tests.
