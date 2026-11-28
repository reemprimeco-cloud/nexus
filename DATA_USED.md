# DATA_USED — synthetic data and assumptions

**Every number in NEXUS is synthetic.** Nothing in this repository is real KGOC data, and it must never be presented as such. The dataset is generated in code by `src/data/seed.ts` from a fixed random seed (`20260148`), so every device shows the same 148 circuits.

**جميع الأرقام في NEXUS افتراضية.** لا يحتوي هذا المستودع على أي بيانات حقيقية للشركة الكويتية لنفط الخليج، ولا يجوز تقديمها على أنها حقيقية. تُولَّد البيانات برمجياً من الملف `src/data/seed.ts` ببذرة عشوائية ثابتة، فتظهر الدوائر الـ148 نفسها على كل جهاز.

---

## 1. What is seeded

| Table | Rows | Notes |
|---|---|---|
| `assets` | 148 | 110 Wafra (onshore, `WF-101`…`WF-210`) + 38 Khafji (offshore, `KF-301`…`KF-338`) |
| `readings` | 746 | 5 UT thickness readings per circuit, 2022 → 2026 (740, all `synced`), plus 6 dummy "entered on this device" readings dated 22–24 Nov 2026 for the technician's list: 3 on healthy circuits (WF-101, WF-102, KF-301) and 3 on warning circuits (WF-109, KF-304, WF-195); two are left `pending` |
| `dosing` | 148 | One inhibitor dosing record per circuit |
| `alerts` | derived | Never seeded — recomputed from the three tables above on every data change |
| `sos` | 0 | Created on device when the technician triggers an SOS |

Seeded status mix (evaluated on 27 Nov 2026): **4 critical · 17 warning · 127 healthy**. Because "inspection overdue" depends on today's date, more circuits will fall due if the demo is run much later.

## 2. Design assumptions

| Item | Assumption |
|---|---|
| Material | API 5L Gr.B / X42 / X52 / X60, SMYS 241 / 290 / 359 / 414 MPa |
| Outside diameter | 168.3, 219.1, 273.1, 323.9, 406.4 or 508 mm (6"–20") |
| Design pressure | 28–96 bar, uniform random |
| **t-min** | From design pressure, Barlow / ASME B31.4 form: `t = P·D / (2·SMYS·F·E)` with `F = 0.72`, `E = 1`, rounded to 0.1 mm, with a 3.0 mm structural floor |
| Original thickness | Back-calculated: first reading + (typical rate × years in service before 2022), rounded to 0.1 mm. It is not taken from a pipe schedule table |
| In service since | 2005–2018 |
| Coordinates | Wafra cluster centred on **28.5894 N, 47.8886 E**; Khafji offshore cluster centred on a fabricated point (28.47 N, 48.78 E). Individual well/circuit positions are fabricated within about ±0.06° lat, ±0.075° lng |

## 3. Process and environment assumptions

| Driver | Range |
|---|---|
| Service | Sour for 70 % of Wafra and 50 % of Khafji circuits, otherwise sweet |
| Water cut | 15–85 % |
| H₂S | 800–18 000 ppm (sour), 5–45 ppm (sweet) |
| CO₂ | 0.5–5.5 mol % |
| Temperature | 38–82 °C |
| Soil | Wafra: sand 50 %, sabkha 30 %, gravel 20 %. Khafji: marine |
| Coating grade | A (intact) … D (failed). 15 % of circuits start at C with poor CP; 20 % drop one grade during the history |
| CP potential | −1080 to −880 mV (protected) or −840 to −720 mV (poorly protected), vs Cu/CuSO₄ |

## 4. Corrosion engine assumptions (`src/lib/corrosion.ts`)

- **Short-term rate** = `(previous − current) / years between readings`. The baseline is the most recent earlier reading that is at least 0.25 years old, so two same-day readings cannot produce a noise-driven rate.
- **Long-term rate** = `(original − current) / age in service`.
- **Governing rate** = the worst of the two (API 570 convention). Negative results (apparent metal growth) are treated as 0.
- **Remaining life** = `(current − t-min) / governing rate`.
- **Next inspection** = last reading + half the remaining life, capped at 10 years.
- A year is 365.25 days.

### Internal vs external split — a screening heuristic, not a standard

UT measures total wall loss; it cannot tell which surface lost the metal. NEXUS attributes the measured rate to each surface with two dimensionless severity indices and reports `internal + external = measured rate`:

- **Internal index** = `(0.4 + 1.6·waterCut) × (1 + 0.25·CO₂%) × H₂S factor × temperature factor`, where the H₂S factor is 1.0 for sweet and 1.3–2.0 for sour service.
- **External index** = `coating factor (A 0.3 · B 0.7 · C 1.5 · D 2.5) × CP factor (0.4 protected at ≤ −850 mV · 0.9 marginal · 1.6 unprotected) × soil factor (gravel 0.6 · sand 0.8 · marine 1.4 · sabkha 1.6)`.
- **Internal share** = `internal index / (internal + external index)`.

These weights were chosen for the demo and are **not calibrated** against any field data or published model. A production version should replace them with a calibrated model (e.g. de Waard–Milliams / NORSOK M-506 for internal CO₂ corrosion) or with direct measurements (ILI, coupons, ER probes).

Remaining life always uses the **total** governing rate, because both surfaces consume the same wall.

## 5. Dosing assumptions (updated)

- **Target inhibitor concentration: 25 ppm** (v/v) on every line.
- `dose (L/day) = Q (L/day) × target (ppm) / 1,000,000 / active fraction`. Flow is entered in m³/day (× 1000), bbl/day (× 158.987) or L/day. The ppm can apply to the total fluid or to the water phase only (Q × water cut).
- **Active fraction of the inhibitor product: 40 %** on every seeded line (assumption — set per product from its data sheet).
- **Inhibitor availability A** = injected ÷ required, capped at 1. Model: `CR_eff = ICR·A + UCR·(1−A)`, with UCR = 0.25 mm/yr × internal severity index and ICR = UCR × (1 − 0.9) (90 % inhibitor efficiency). Uncalibrated screening values; they explain dosing alerts, while remaining life still comes from measured UT rates.
- Flow rate: 300–4 200 m³/day. Injected dose: 96–108 % of required on normal lines.

## 6. Early-warning thresholds (`src/lib/alerts.ts`)

| Alert | Warning | Critical |
|---|---|---|
| Inhibitor dosing | Injected < 80 % of required | Injection stopped (0 L/day) |
| Rate spike | Short-term ≥ 2 × long-term and ≥ 0.125 mm/yr | …and short-term ≥ 0.5 mm/yr |
| Approaching t-min | Margin ≤ 20 % of t-min, or life ≤ 5 yr | Margin ≤ 10 % of t-min, or life ≤ 2.5 yr |
| Inspection overdue | Past the next-inspection date | Overdue by more than 365 days |

Thresholds are demo values, held in one object so they can be tuned to KGOC's integrity standards.

## 7. Deliberate edge cases

| Circuit(s) | Scenario |
|---|---|
| **WF-204** | Near-failure: inhibitor stopped (0 of 60 L/day), internal rate **0.61 mm/yr**, remaining life **2.1 yr**. The last two readings are back-solved through the engine so these figures hold exactly |
| **WF-118** | Thickness **6.80 mm** vs t-min **6.2 mm** (margin under 10 %) |
| KF-317 | Second line with injection stopped |
| WF-131, WF-176 | Sudden rate spike in the 2025→2026 interval (about 3.5–4 × the earlier rate) |
| KF-309 | Severe spike: 0.56 mm/yr against a 0.14 mm/yr history |
| WF-143, KF-322 | Overdue inspection: last inspected January 2025 with about 3 years of life left |
| WF-109, WF-152, WF-167, WF-188, KF-304, KF-327, KF-333 | Approaching t-min (warning band) |
| WF-112, WF-139, WF-161, WF-195, KF-312, KF-330 | Under-dosed at 50–74 % of the required dose |
| About 22 % of the rest | Near-perfect pipes: 0.02–0.045 mm/yr, 15+ years of life |

`src/data/seed.test.ts` asserts the circuit count, the five-reading history, the WF-204 and WF-118 figures and the anomaly set.

## 8. Technicians (synthetic)

| Employee ID | Name | Field | Shift | Monthly target | Nov 2026 readings |
|---|---|---|---|---|---|
| 100001 | أحمد | Wafra | Morning 06–14, Sun–Thu | 30 | 22 (2 pending sync) |
| 100003 | عبدالله | Khafji | Morning 06–14, Sun–Thu | 20 | 14 |
| 100002 | فهد | Wafra | Evening 14–22, Sun–Thu | 25 | 27 |
| 100007 | سعد | Khafji | Evening 14–22, Sun–Thu | 10 | 6 |
| 100004 | خالد | Khafji | Night 22–06, Sun–Thu | 15 | 7 |
| 100008 | ناصر | Wafra | Night 22–06, Sun–Thu | 15 | 12 |
| 100005 | محمد | Wafra | Weekend day 06–18, Fri–Sat | 12 | 10 |
| 100009 | بدر | Wafra | Weekend day 06–18, Fri–Sat | 10 | 8 |
| 100010 | علي | Wafra | Weekend night 18–06, Fri–Sat | 10 | 8 |
| 100011 | حمد | Khafji | Weekend night 18–06, Fri–Sat | 8 | 3 |
| 100006 | يوسف | Wafra | Morning, Sun–Thu (account disabled) | 30 | 3 |

- The roster puts two active technicians on every shift, so at least two are on duty at every hour of the week (checked by a unit test).

- Technicians are identified by a first name only; names and phone numbers are invented and are not real employees.
- Every seeded account's password is `tech-demo` (stored hashed).
- Their November readings land only on circuits with no deliberate anomaly, one reading per circuit, and continue each circuit's own wall-loss trend, so they do not change any circuit's status.
- Positions of seeded technicians during their shift are simulated: a deterministic route that spends 35 minutes at a circuit and 20 minutes driving to the next, within their field. The position is computed from the clock alone, so the technician's screen and the manager's screen show the same coordinates at the same moment on any device, refreshed every 5 seconds. Demo accounts never send the device's real GPS. Positions are labelled "simulated" in the app.

## 9. Severity bands and immediate-action tier

- Corrosion-rate bands (configurable, industry-typical): ≤ 0.1 low · 0.1–0.5 moderate · 0.5–1.0 high · > 1.0 mm/yr severe.
- Immediate-action tier, modeled on 49 CFR 192.933 and operator-configurable: wall loss over 80 % of the original wall, predicted failure pressure ≤ 1.1 × operating pressure, or wall below t-min.
- Predicted failure pressure is a screening estimate: Barlow with flow stress = 1.1 × SMYS on the remaining wall (not a B31G / RSTRENG defect assessment). The circuit's design pressure stands in for its operating pressure.
- No seeded circuit is in an immediate-action condition (checked by a test); emergency reports fire only on new readings or manual escalation.
- Re-inspection policy used by recommendations: 7 days for critical alerts, 30 days for warnings (configurable).

## 10. AI analyst and reports

- The AI analyst receives only numbers computed by the engine; answers with any other number are rejected. The rule-based fallback is deterministic.
- Without an API key the app shows a **simulated** demo analyst (composed in the app from the same numbers, labelled as simulated). It is not a model output.
- Reports contain synthetic data and carry the footer "Synthetic demo data — not a real KGOC record". Document numbers restart per type each year on the device.

## 11. Stubs — what is simulated

- **Sign-in**: two hard-coded demo accounts (`100001` / `tech-demo`, `200001` / `manager-demo`) shipped in the client and shown on the login page. This is not authentication.
- **Report email**: mailto only; the PDF is attached by the user. Automatic sending with the attachment is Phase 2.
- **Scheduled weekly report**: the app shows "next report: Thursday"; the manager generates it. Automatic generation is Phase 2.
- **Sync**: no server exists. "Sync" flips `pending` readings to `synced` when the device is online.
- **SOS channels**: API, SMS and satellite are all stubs that return a simulated success. Nothing is sent to a real safety desk.
- **Satellite**: a web app cannot reach iOS Emergency SOS via satellite, Android satellite messaging or a paired Garmin inReach / Iridium device. The channel is a labelled simulation; no satellite API is called.
- **Cellular / satellite availability**: the browser cannot read these, so they are switched by hand in the technician's signal simulator.
