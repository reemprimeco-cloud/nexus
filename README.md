# NEXUS — Pipeline Corrosion Early-Warning

Offline-first PWA for the remote **Wafra** (onshore) and **Khafji** (offshore) fields. Bilingual (Arabic RTL first, English second), mobile-first, and fully usable with no connection.

> **Hackathon MVP. All data is synthetic** — nothing here is real KGOC data. See [DATA_USED.md](./DATA_USED.md).

```bash
npm install
npm run dev        # development server
npm test           # unit tests (formulas, thresholds, SOS chain, seed)
npm run build      # typecheck + production build → dist/ (installable PWA)
npm run preview    # serve the production build (service worker active)
npm run build:public   # public demo build → dist-public/ (PWA; NEXUS mark on the sign-in page, KGOC emblem in the header after sign-in)
npm run build:preview  # single self-contained HTML demo → dist-preview/ (no service worker; same logo placement as the public build)
```

To try offline mode: run `npm run build && npm run preview`, open the app once, then switch the network off and reload.

---

## Overview

Field technicians record ultrasonic wall-thickness readings on site, often with no coverage. NEXUS turns each reading into a corrosion rate, a remaining life and a next inspection date on the device itself, raises alerts before a circuit reaches its minimum thickness, and tells operations how much inhibitor each line is short.

Sign-in uses two demo accounts shown on the login page (not real security): technician `100001` / `tech-demo`, manager `200001` / `manager-demo`.

## The 3 features

### 1. Corrosion Monitoring Engine (internal + external)

- Per circuit: short-term rate `(prev − curr) / years`, long-term rate `(original − curr) / age`, and the worst of the two governs (API 570).
- Remaining life `= (current − t-min) / governing rate`; next inspection at half the remaining life.
- The measured rate is split into internal and external components from process drivers (water cut, H₂S, CO₂, temperature) and external drivers (coating grade, CP potential, soil).
- **Technician reading form** — a reading is saved to IndexedDB at once with GPS coordinates and a timestamp, and shows as *pending sync* until the device is online.
- **Offline GPS** — `navigator.geolocation`, with a last-known-position fallback.
- **Field map and navigation (Technician → Map)** — a real map (Leaflet) with every circuit in Wafra and Khafji, the technician's live position, and straight-line distance plus compass direction to the selected circuit. Two layers: a base map bundled with the app (coast and borders, Natural Earth) that always works offline, and OpenStreetMap street tiles on top when online. Street tiles already viewed, or saved with “Save this field for offline”, are kept by the service worker and shown offline. It is not road routing: a button hands the destination to the phone's maps app for that. The public OpenStreetMap tile server is fine for a demo; production needs its own tile source.
- **Value double-check** — a reading below t-min, or more than 20 % under the last one, must be confirmed before it is saved (catches slips such as 0.68 for 6.8).
- **SOS with channel fallback** — internet (API) → cellular (SMS) → satellite → store locally and retry. A confirmation names the channel used, the coordinates and the time.

### 2. Early-Warning Alert System

Every circuit is re-evaluated on each data change (and once a minute). Alerts, each Critical or Warning: inhibitor dosing stopped / under-dosed, corrosion rate spiking, thickness approaching t-min, inspection overdue. The manager dashboard shows the counts and a prioritised list. Saving a reading or changing a dosing value flips alerts live.

### 3. Inhibitor Dosing Calculator

`dose (L/day) = flow rate (m³/day) × target (ppm) × 0.001`. Edit flow rate, target ppm or injected volume and the required dose, achieved concentration and deficit recompute as you type. *Apply* stores the values and re-runs the alerts.

### Supporting: AI Corrosion Analyst (enhances Features 1 and 2)

Compute-then-explain. **The model never calculates**: every number comes from `src/lib/corrosion.ts`.

- `buildPayload()` (`src/lib/aiAnalyst.ts`) collects only already-computed values plus the thresholds that were crossed (metric, value, threshold, unit, and the standard or rule).
- `POST /api/explain` (`api/explain.ts`, a Vercel Function) sends that payload to Claude (`claude-opus-5-5`) with the fixed system prompt in `src/lib/analystContract.ts`, asking for JSON with four slots: triggering metric, API RP 571 mechanism, explanation, recommended action, plus confidence.
- **Grounding check:** the answer is rejected if it contains any number that is not in the payload (checked on the server and again in the browser). The app then shows the rule-based explanation and says why.
- **Rule-based fallback** (`ruleExplain`) fills the same slots with no model: offline, without an API key, or when the answer is rejected.
- **Offline:** the Explain button is disabled ("Needs connection"); a basic explanation is available, and the AI request can be queued to run when the network returns.
- **Key handling:** the API key lives only in the Vercel project's `ANTHROPIC_API_KEY` environment variable, never in the browser bundle. The endpoint accepts only the exact computed-payload schema (so it cannot be used as a general chatbot), same-origin requests only, and a per-instance rate limit. Without the key it answers 503 and the app shows the **demo analyst** instead (below).
- **Demo mode (no API key):** the Explain button still works. The app composes a simulated AI-style answer from the same computed numbers, after a short "thinking" delay, and labels it **"Demo AI · simulated, no API key"** with a warning that it is not a real AI response. It obeys the same rule (only numbers from the payload; a unit test checks it). Adding `ANTHROPIC_API_KEY` switches to the real model with no code change. The single-file preview build is always in demo mode.
- The prompt asked for temperature 0.2; this model does not accept sampling parameters, so the call uses low effort and structured JSON output instead.

### Supporting: official report export (layer over Feature 2 and the dashboard)

- **Weekly status report** (`KGOC-COR-WR-YYYY-NNN`): all circuits with internal and external rates, severity band, remaining life and next inspection; the controlling (worst) circuit; active alerts with rule-based recommendations; a remaining-life chart. The dashboard shows "next report: Thursday".
- **Emergency report** (`KGOC-COR-EMG-YYYY-NNN`): red "URGENT — IMMEDIATE ACTION / عاجل" banner and event timestamp. Fires automatically when a reading puts a circuit into an immediate-action condition (tier modeled on 49 CFR 192.933: wall loss over 80 %, predicted failure pressure ≤ 1.1 × operating, or wall below t-min — operator-configurable), and from the **Escalate / تصعيد فوري** button on critical alerts.
- **PDF on the device, offline:** jsPDF + jspdf-autotable, loaded only when needed; KGOC logo and an Arabic-capable font embedded; bilingual header, document number, issue time, "Company Confidential", page X of Y, Prepared / Reviewed / Approved block; tables built from data; charts drawn on a canvas and inserted as PNG.
- **Immutable register:** each report is stored once with its document number, time, author and SHA-256 of the PDF. It cannot be edited or deleted, and "Reset demo data" keeps it (API RP 580 auditability).
- **Email:** Send opens the email app with recipient, subject and summary. A mailto link cannot attach a file, and the app says so: the user attaches the downloaded PDF. Automatic sending with the attachment is Phase 2.

### Realism corrections in the engine

- Dosing: `L/day = Q (L/day) × ppm / 1,000,000 / active fraction`, flow in m³/day, bbl/day (× 158.987) or L/day, ppm on total fluid or the water phase only.
- Inhibitor availability `A`: `CR_eff = ICR·A + UCR·(1−A)`. With 90 % inhibitor efficiency, a drop from A = 1.0 to 0.9 raises the effective rate by ×1.9. Dosing alerts now show availability and the model rate.
- Severity bands (configurable): ≤ 0.1 low · 0.1–0.5 moderate · 0.5–1.0 high · > 1.0 mm/yr severe.

### Supporting: technician management (Manager → Team)

- **Accounts:** add a technician (name, 6-digit employee ID used to sign in, Kuwaiti mobile, field, shift, monthly target, password), edit, reset the password, disable or re-enable. Passwords are stored as PBKDF2-SHA256 hashes, never in plain text; a disabled account cannot sign in.
- **Reports per technician:** readings this month / last 7 days / today, circuits inspected, findings on circuits that are now critical or warning, pending sync, last reading, a 14-day activity chart and recent readings. Every field reading is stamped with the technician who took it.
- **Monthly target:** progress bar per technician and for the team.
- **Location during shift only:** the technician's device reports its GPS position every 5 minutes while they are on shift (Kuwait time); the technician sees a banner saying so. The manager sees the team map and each technician's route since the shift started. Outside the shift no location is recorded or shown.
- Seeded with eleven synthetic technicians (one disabled), two per shift, so at least two are on duty at every hour. Shifts: morning 06:00–14:00, evening 14:00–22:00 and night 22:00–06:00 Sun–Thu; weekend day 06:00–18:00 and weekend night 18:00–06:00 Fri–Sat.
- **Live simulated position (demo accounts):** computed from the clock, so the technician's own screen and the manager's screen show the same coordinates at the same moment on any device, updated every 5 seconds. Readings and SOS from a demo account use that position too.
- **Demo limits:** with no backend, accounts and positions live on one device. A technician's real position reaches the manager only when both use the same device; seeded accounts use a clearly labelled simulated route, which needs no server to stay in sync. Phase 2 sends positions and accounts through the server.

Supporting UI: KPI tiles, readings table, thickness-trend chart, dosing chart, and an offline asset map drawn from stored coordinates.

## Demo script

1. **Manager → Overview**: 148 circuits, 4 critical, 17 warning. Open `WF-204` (inhibitor stopped, 0.61 mm/yr internal, 2.1 yr left).
2. **Manager → Dosing**: select `WF-204`, set injected to `60`, *Apply* — the "dosing stopped" alert clears.
3. **Technician → Reading**: pick a healthy circuit, enter a thickness just above its t-min, save. It turns critical at once and the reading shows *pending sync*, then *synced*.
4. Switch the network off and save another reading — it stays pending, then syncs when the network returns.
5. **Technician → Safety**: press SOS. Turn off Internet, then Cellular, then Satellite in the signal simulator to walk the fallback chain; with all three off the SOS is queued and sent when a channel returns.

## Architecture

```
src/
  lib/          pure, unit-tested logic — no I/O
    corrosion.ts   rates, remaining life, next inspection, t-min, dosing
    alerts.ts      threshold rules and prioritisation
    sos.ts         sendSOS() fallback chain (transports injected)
    geo.ts         geolocation + last-known fix
  data/
    repository.ts      NexusRepository interface (the storage contract)
    dexieRepository.ts IndexedDB implementation (Dexie)
    seed.ts            deterministic 148-circuit generator
  services/     the only code that mutates data; every write re-runs the alerts
  hooks/        live store shared by all screens, GPS, background sync
  state/        language, theme, demo role, connectivity
  components/ · pages/   Login → Technician | Manager
```

- **No backend.** All data is seeded into IndexedDB and all computation runs in the browser.
- **Repository pattern.** UI and services depend only on `NexusRepository`. Phase 2 replaces one line in `src/data/index.ts` with an API-backed implementation; no UI change.
- **Offline.** The service worker (`vite-plugin-pwa`, Workbox) precaches the app shell, fonts and the bundled seed generator. Writes go to IndexedDB first; a `syncState` flag tracks what still has to be uploaded.
- **Auth.** A route guard already enforces role → screen; real role-based auth replaces `signIn()` in `src/state/app.tsx`.
- **Brand.** NEXUS identity from the brand kit (`docs/brand/NEXUS-Brand-Kit.pdf`): gradient “X” mark, Orbitron wordmark, Arabic lockup «نكسس», Electric Violet `#8B5CF6`, Cyan Pulse `#22D3EE`, Deep Navy `#0B1220`. Tokens are CSS variables with light and dark themes; the technician screen uses the violet accent and the manager screen the cyan accent. Filled buttons use a deeper step of each hue (`#7C3AED`, `#0E7490`) so white text meets WCAG AA. Status colours stay functional: danger `#C62828`, warning `#B9770A`, ok `#1D7A52`. Numbers always render LTR with tabular figures.
- **Placement.** The KGOC logo leads: top of the login page and the start of the header on every screen. NEXUS appears as a small “Done by NEXUS” credit in the footer.
- **KGOC logo.** Shown in the header (emblem, `src/assets/kgoc-logo.png`) and on the login page (emblem + name, `src/assets/kgoc-logo-full.png`). Both are cropped from a supplied banner image and are low resolution; replace them with the official vector files under the same names (`.svg` works) for a sharp result.

Stack: React 18, TypeScript (strict), Vite, Tailwind CSS, Dexie, React Router, Recharts, Vitest.

### What is a stub

Sign-in (two hard-coded demo accounts), sync, and all three SOS channels are stubs. In particular a web app cannot reach emergency-satellite services, so the satellite channel is a labelled simulation and no satellite API is called. Cellular and satellite availability are set by hand in the technician's *signal simulator*, because a browser cannot read them.

The manager's asset map is an offline SVG plot of the stored coordinates. The technician's map uses Leaflet rather than MapLibre.

## Data Used

All data is synthetic. Key assumptions (full list in [DATA_USED.md](./DATA_USED.md)):

- 148 circuits: 110 Wafra + 38 Khafji; 5 thickness readings each, 2022–2026.
- Target inhibitor concentration **25 ppm**.
- **t-min from design pressure** (Barlow, design factor 0.72), 3.0 mm structural floor.
- **Inspection interval = half the remaining life**, capped at 10 years.
- Base coordinates near Wafra (28.5894, 47.8886); individual well positions are fabricated.
- The internal/external split is an uncalibrated screening heuristic.
- Edge cases: `WF-204` (inhibitor stopped, 0.61 mm/yr, 2.1 yr), `WF-118` (6.8 mm vs t-min 6.2 mm), rate spikes, overdue inspections, and near-perfect pipes with 15+ years of life.

## KGOC integration note

NEXUS is a field-edge data source, not a system of record.

- **Feeds the Digital Twin** — readings, computed rates, remaining life and alerts are structured per circuit and can be published to the Digital Twin as condition data for each asset.
- **Complements Oracle Fusion — does not replace it.** Asset master data, work orders and maintenance history stay in Oracle Fusion. NEXUS would read the asset register from it and hand back inspection findings and recommended inspection dates.

Both integrations are Phase 2; nothing in the MVP connects to either system.

## Roadmap

| Phase | Scope |
|---|---|
| **MVP (this build)** | On-device engine, alerts, dosing calculator, offline PWA, synthetic data |
| **Phase 2** | Server-side report email with the PDF attached (Resend/SendGrid); scheduled Thursday weekly reports; RAG store and trained prediction model for the analyst; Node/Express + PostgreSQL API behind `NexusRepository`; real sync with conflict handling; role-based auth; Digital Twin and Oracle Fusion connectors; SMS gateway for SOS |
| **Phase 3** | Native build for real satellite SOS (iOS/Android satellite messaging, Garmin inReach / Iridium over Bluetooth); MapLibre with offline tile and road packs for turn-by-turn routing to real asset coordinates from the KGOC register; calibrated internal-corrosion model; inline-inspection and probe data |

---

# NEXUS — نظام الإنذار المبكر لتآكل خطوط الأنابيب

تطبيق ويب تقدّمي يعمل أولاً بدون اتصال، لحقلي **الوفرة** (البري) و**الخفجي** (البحري). ثنائي اللغة (العربية أساسية والإنجليزية ثانوية)، مصمَّم للهاتف أولاً، ويعمل كاملاً دون إنترنت.

> **نسخة أولية لمسابقة هاكاثون. جميع البيانات افتراضية** وليست بيانات حقيقية للشركة. راجع [DATA_USED.md](./DATA_USED.md).

## نظرة عامة

يسجّل الفنيون قراءات سماكة الجدار بالموجات فوق الصوتية في مواقع قد لا تتوفر فيها تغطية. يحوّل NEXUS كل قراءة على الجهاز نفسه إلى معدل تآكل وعمر متبقٍّ وموعد للفحص القادم، ويصدر التنبيهات قبل أن تبلغ الدائرة الحد الأدنى للسماكة، ويبيّن مقدار العجز في حقن مانع التآكل لكل خط.

تسجيل الدخول بحسابين تجريبيين يظهران في صفحة الدخول (ليست حماية حقيقية): الفني `100001` / `tech-demo`، المدير `200001` / `manager-demo`.

## الميزات الثلاث

### 1. محرك مراقبة التآكل (الداخلي والخارجي)

- لكل دائرة: المعدل قصير المدى `(السابقة − الحالية) ÷ السنوات`، والمعدل طويل المدى `(الأصلية − الحالية) ÷ العمر`، ويُعتمد الأسوأ بينهما (وفق API 570).
- العمر المتبقي `= (السماكة الحالية − الحد الأدنى) ÷ المعدل الحاكم`، والفحص القادم عند نصف العمر المتبقي.
- يُوزَّع المعدل المقاس بين داخلي وخارجي بحسب عوامل التشغيل (نسبة الماء، H₂S، CO₂، الحرارة) والعوامل الخارجية (حالة الطلاء، جهد الحماية الكاثودية، التربة).
- **نموذج قراءة الفني**: تُحفظ القراءة فوراً في IndexedDB مع الإحداثيات والوقت، وتظهر «بانتظار المزامنة» إلى أن يعود الاتصال.
- **تحديد الموقع بدون اتصال** عبر مستقبِل الجهاز، مع الرجوع إلى آخر موقع معروف.
- **خريطة الحقل والملاحة (الفني ← الخريطة)**: خريطة حقيقية فيها جميع دوائر الوفرة والخفجي وموقع الفني المباشر، مع المسافة بخط مستقيم والاتجاه بالبوصلة إلى الدائرة المختارة. طبقتان: خريطة أساسية مخزّنة في التطبيق (الساحل والحدود) تعمل دائماً بدون اتصال، وخريطة شوارع OpenStreetMap فوقها عند الاتصال. ما سبق عرضه أو حفظه بزر «حفظ خريطة هذا الحقل» يبقى متاحاً بدون اتصال. ليست مسار طريق؛ يوجد زر يرسل الوجهة إلى تطبيق الخرائط في الهاتف.
- **التحقق من القيمة**: القراءة الأقل من الحد الأدنى أو التي تنخفض أكثر من 20% عن آخر قراءة تتطلب تأكيداً قبل الحفظ.
- **الاستغاثة بتسلسل القنوات**: الإنترنت ← الرسائل النصية ← الأقمار الصناعية ← الحفظ محلياً وإعادة المحاولة. تظهر رسالة تأكيد تذكر القناة المستخدمة والإحداثيات والوقت.

### 2. نظام تنبيهات الإنذار المبكر

يُعاد تقييم كل دائرة عند أي تغيير في البيانات (ومرة كل دقيقة). التنبيهات، حرجة أو تحذيرية: توقف حقن مانع التآكل أو نقصه، ارتفاع مفاجئ في معدل التآكل، اقتراب السماكة من الحد الأدنى، تجاوز موعد الفحص. تعرض لوحة المدير الأعداد وقائمة مرتبة حسب الأولوية، وأي قراءة جديدة أو تعديل في الحقن يغيّر التنبيهات مباشرة.

### 3. حاسبة حقن مانع التآكل

`الجرعة (لتر/يوم) = معدل التدفق (م³/يوم) × التركيز المستهدف (ppm) × 0.001`. عدّل التدفق أو التركيز المستهدف أو الكمية المحقونة، فتُحسب الجرعة المطلوبة والتركيز المتحقق والعجز أثناء الكتابة. زر «تطبيق» يحفظ القيم ويعيد تقييم التنبيهات.

واجهات مساندة: بطاقات المؤشرات، جدول القراءات، مخطط اتجاه السماكة، مخطط الحقن، وخريطة أصول تعمل بدون اتصال من الإحداثيات المخزّنة.

### مساند: إدارة الفنيين (المدير ← الفنيون)

- **الحسابات:** إضافة فني (الاسم، الرقم الوظيفي من 6 أرقام للدخول، الهاتف، الحقل، الدوام، الهدف الشهري، كلمة المرور)، تعديله، تغيير كلمة المرور، تعطيل الحساب وتفعيله. كلمات المرور مخزّنة مشفّرة وليست نصاً صريحاً.
- **تقارير كل فني:** قراءات الشهر وآخر 7 أيام واليوم، الدوائر المفحوصة، الملاحظات الحرجة والتحذيرية، القراءات غير المتزامنة، آخر قراءة، مخطط نشاط 14 يوماً، وآخر القراءات. كل قراءة ميدانية تُسجّل باسم الفني الذي أخذها.
- **الهدف الشهري:** شريط إنجاز لكل فني وللفريق.
- **الموقع أثناء الدوام فقط:** جهاز الفني يرسل موقعه كل 5 دقائق أثناء دوامه بتوقيت الكويت، ويظهر له تنبيه بذلك. يرى المدير خريطة الفريق ومسار كل فني منذ بداية الدوام، ولا يُسجّل أو يُعرض أي موقع خارج الدوام.
- **حدود العرض التجريبي:** بدون خادم تبقى الحسابات والمواقع على جهاز واحد؛ الحسابات التجريبية تعرض مساراً محاكى مُعلَّماً بوضوح. المرحلة الثانية تنقلها عبر الخادم.

## البنية

- **لا يوجد خادم.** تُزرع البيانات في IndexedDB وتجري جميع الحسابات في المتصفح.
- **نمط المستودع (Repository).** الواجهة تعتمد على `NexusRepository` فقط؛ وفي المرحلة الثانية يُستبدل سطر واحد في `src/data/index.ts` بتنفيذ يتصل بواجهة برمجية وقاعدة PostgreSQL دون أي تغيير في الواجهة.
- **العمل بدون اتصال.** يخزّن عامل الخدمة هيكل التطبيق والخطوط ومولّد البيانات مسبقاً، وتُكتب البيانات في IndexedDB أولاً مع علامة `syncState`.
- **المعادلات** في `src/lib/corrosion.ts` دوال صرفة مغطاة باختبارات Vitest.
- **الهوية.** هوية NEXUS وفق دليل العلامة (`docs/brand/NEXUS-Brand-Kit.pdf`): علامة «X» المتدرجة، خط Orbitron، والشعار العربي «نكسس»، بالألوان البنفسجي `#8B5CF6` والسماوي `#22D3EE` والكحلي `#0B1220`.
- **شعار الشركة.** يظهر في الشريط العلوي (`src/assets/kgoc-logo.png`) وفي صفحة الدخول (`src/assets/kgoc-logo-full.png`). الملفان مقتطعان من صورة منخفضة الدقة؛ استبدلهما بالملفات الرسمية بالاسم نفسه للحصول على وضوح أفضل.

**ما هو محاكاة:** تسجيل الدخول، والمزامنة، وقنوات الاستغاثة الثلاث. تطبيق الويب لا يستطيع الوصول إلى خدمات الاستغاثة عبر الأقمار الصناعية، لذا فهذه القناة محاكاة مُعلَّمة بوضوح ولا يُستدعى أي نظام حقيقي. وتُضبط حالة الشبكة الخلوية والأقمار الصناعية يدوياً من «محاكي الإشارة».

## البيانات المستخدمة

جميع البيانات افتراضية. أهم الافتراضات (القائمة الكاملة في [DATA_USED.md](./DATA_USED.md)):

- 148 دائرة: 110 في الوفرة و38 في الخفجي، ولكل دائرة 5 قراءات سماكة بين 2022 و2026.
- التركيز المستهدف لمانع التآكل **25 ppm**.
- **الحد الأدنى للسماكة من ضغط التصميم** (معادلة بارلو، معامل تصميم 0.72) بحد إنشائي أدنى 3.0 مم.
- **فترة الفحص = نصف العمر المتبقي**، بحد أقصى 10 سنوات.
- الإحداثيات الأساسية قرب الوفرة (28.5894، 47.8886)، ومواقع الآبار مختلَقة.
- توزيع التآكل بين داخلي وخارجي نموذج تقريبي غير معايَر.
- حالات خاصة: `WF-204` (توقف الحقن، 0.61 مم/سنة، 2.1 سنة)، `WF-118` (6.8 مم مقابل حد أدنى 6.2 مم)، ارتفاعات مفاجئة، فحوص متأخرة، وأنابيب شبه مثالية بعمر يتجاوز 15 سنة.

## التكامل مع أنظمة الشركة

- **يغذّي التوأم الرقمي**: القراءات والمعدلات والعمر المتبقي والتنبيهات منظَّمة لكل دائرة ويمكن نشرها كبيانات حالة للأصل.
- **يكمّل Oracle Fusion ولا يستبدله**: تبقى بيانات الأصول وأوامر العمل وسجل الصيانة في Oracle Fusion، ويقرأ NEXUS سجل الأصول منه ويعيد إليه نتائج الفحص ومواعيد الفحص المقترحة.

كلا التكاملين ضمن المرحلة الثانية، ولا تتصل النسخة الحالية بأي من النظامين.

## خارطة الطريق

| المرحلة | النطاق |
|---|---|
| **النسخة الأولية (الحالية)** | المحرك والتنبيهات وحاسبة الحقن على الجهاز، تطبيق يعمل بدون اتصال، بيانات افتراضية |
| **المرحلة الثانية** | خادم Node/Express مع PostgreSQL، مزامنة فعلية، صلاحيات حسب الدور، ربط التوأم الرقمي و Oracle Fusion، بوابة رسائل نصية للاستغاثة |
| **المرحلة الثالثة** | تطبيق أصلي للاستغاثة الفعلية عبر الأقمار الصناعية، خرائط MapLibre بحزم تعمل بدون اتصال، نموذج تآكل داخلي معايَر |
