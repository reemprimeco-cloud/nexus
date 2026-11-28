# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two first-class users, confirmed equal in priority.

- **Field technicians** at Wafra (onshore) and Khafji (offshore). They record ultrasonic wall-thickness readings, coating and cathodic-protection data on site, often with no network, and need GPS, SOS and directions to the circuit. They work set shifts in Kuwait time.
- **Integrity managers.** They triage which circuits need action, escalate critical conditions, manage the inhibitor dosing, issue weekly and emergency reports, and manage technician accounts, targets and shift locations.

The current audience for the build is a hackathon demonstration for Kuwait Gulf Oil Company (KGOC).

## Product Purpose
NEXUS is an offline-first pipeline corrosion early-warning system for KGOC's remote Wafra and Khafji fields. It turns inspection readings into corrosion rates (internal and external), remaining life and next inspection dates; raises alerts before a circuit reaches its danger limit; and shows how much inhibitor each line is short. Success for the MVP: three features working end to end on realistic synthetic data, clearly separated from the supporting capabilities.

## Positioning
Early warning that works with no connectivity at remote sites, with an AI analyst that only explains numbers the engine already computed. A neighbouring product could not truthfully claim all three together: warns before the limit, offline-first on site, and AI that never calculates.

## Operating Context
- Fields: Wafra (onshore) and Khafji (offshore); sour heavy crude. 148 synthetic circuits.
- Shifts (Kuwait time, UTC+3): morning, evening and night Sunday–Thursday; weekend day and night Friday–Saturday. Technician location is shown to managers during the shift only.
- Weekly status report on Thursday; emergency report on an immediate-action condition (tier modelled on 49 CFR 192.933, configurable; KGOC sets its own).
- Integration intent (Phase 2): feeds KGOC's Digital Twin and complements Oracle Fusion; it does not replace it.

## Capabilities and Constraints
- **Exactly three features:** the monitoring engine (internal and external), the early-warning alert system, and the inhibitor dosing calculator. GPS, SOS, dashboard, technician management, reports and AI are supporting capabilities and are never described as features.
- **AI never calculates.** All corrosion maths lives in `src/lib/corrosion.ts` (pure, tested). The analyst explains and recommends only; an answer containing any number the engine did not compute is rejected. A rule-based explanation and a clearly labelled simulated demo analyst work with no API key.
- **Offline-first.** Readings, calculations, dosing, alerts, maps (base map plus saved street tiles) and PDF export work with no network. Only the real AI call and server email need a connection.
- **MVP vs Phase 2.** MVP is fully on-device (IndexedDB behind a repository interface). Phase 2: backend, server-side email with attachment, scheduled reports, RAG store, trained prediction model.
- **Simulated in the MVP:** sign-in (demo accounts), sync, SOS channels (internet, SMS, satellite), cellular and satellite availability, technician positions of demo accounts, report email (mailto, no attachment).
- **Stack:** React, TypeScript (strict), Vite, Tailwind, Dexie, Leaflet, Recharts, jsPDF; deployed on Vercel from GitHub.
- **Current behaviour, not a binding rule:** the public deployment omits the KGOC logo from the sign-in page and shows it after sign-in; the local build shows it on both.

## Brand Commitments
- NEXUS identity from the supplied brand kit (`docs/brand/NEXUS-Brand-Kit.pdf`): gradient "X" mark, Orbitron wordmark, Arabic lockup «نكسس», Electric Violet #8B5CF6, Cyan Pulse #22D3EE, Deep Navy #0B1220. A small "Done by NEXUS" credit sits in the footer.
- The KGOC logo leads the header after sign-in.
- Confirmed constraint: **Arabic-first bilingual** (Arabic RTL primary, English secondary), numerals always left-to-right, Kuwait context (KWD, +965, Kuwait calendar and time).
- Confirmed constraint: **synthetic data is always labelled** and never presented as real KGOC data; simulated channels are labelled as simulated.
- Confirmed constraint: **standards basis**: corrosion maths per API 570, damage mechanisms per API RP 571, auditability per API RP 580, emergency tier modelled on 49 CFR 192.933.

## Evidence on Hand
- Synthetic dataset generated in `src/data/seed.ts` (148 circuits, five readings each 2022–2026, eleven technicians); assumptions in `DATA_USED.md`.
- Edge cases built in: WF-204 (inhibitor stopped, 0.61 mm/yr, 2.1 years left), WF-118 (6.8 mm against a 6.2 mm t-min).
- KGOC logo files are low-resolution crops from images the user supplied (`src/assets/kgoc-logo*.png`); the official vector artwork is not yet available.
- Absent, and not to be fabricated: any real KGOC data, customer or pilot evidence, real SMS, satellite or email integration, and a configured AI API key.

## Product Principles
1. **Warn before the limit, and show the numbers.** Every alert states the metric, the threshold crossed and the values behind it.
2. **Compute, then explain.** The engine owns every number; the AI only explains them.
3. **Offline is the normal case.** Remote sites lose connectivity; the app degrades gracefully and never blocks on the network.
4. **Say what is simulated.** Stubs, demo accounts and synthetic data are labelled wherever they appear.
5. **Two roles, one record.** Technicians capture and managers triage from the same data, in the same two languages.

## Accessibility & Inclusion
- Arabic RTL with left-to-right numerals and tabular figures.
- Responsive down to 360px; light and dark themes.
- WCAG AA contrast, touch targets of at least 44px, text no smaller than 12px, visible keyboard focus, reduced-motion support.
- Known gap: the Leaflet map markers are not keyboard-operable; the circuit list is the keyboard route and the map says so.
