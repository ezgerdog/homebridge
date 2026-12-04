# HomeBridge — Compatibility Engine Specification v0

- **Model version:** `2026.12-v0`
- **Status:** Implemented in `packages/matching` (v0.1.0) — weights and thresholds are still **unvalidated product assumptions**
- **Date:** 2026-12-01
- **Implementation target:** `packages/matching` (pure TypeScript, no I/O)

---

## 1. Purpose and limits

The engine answers: *"Given what a student and a host have each told us, how well do their stated preferences and constraints fit?"*

It is **not**: a safety assessment, a psychological assessment, a prediction of relationship success, a measure of personal worth, or a probability of a successful stay. Every UI surface that shows a result must link to this disclaimer.

Engineering properties: deterministic, pure, versioned, configurable, explainable, independently testable, separate from presentation.

## 2. Interface

```ts
evaluate(student: StudentMatchInput, listing: ListingMatchInput, model: ModelConfig): MatchResult
```

- Pure function: same inputs → byte-identical output (no clock, randomness or locale inside).
- The caller supplies all inputs, including precomputed `distanceKm` (from server-side exact coordinates) and a reference date.

### 2.1 Inputs

```ts
type Likert = 1 | 2 | 3 | 4 | 5;

interface StudentMatchInput {
  profileVersion: number;
  budget: { maxMonthlyTotal: number | null; mandatory: boolean };   // minor units not needed: whole currency units
  dates: { moveIn: string /* ISO date */; desiredMonths: number } | null;
  lifestyle: Partial<Record<LifestyleItem, Likert>>;
  social: Partial<Record<SocialItem, Likert>>;
  assistance: { maxWeeklyHours: number /* 0..6 */; categories: AssistanceCategory[] } | null;
  ruleAcceptance: Partial<Record<HouseRuleKey, boolean>>;
  dealBreakers: { smoking: 'NEVER' | 'OUTSIDE_OK' | 'ANY'; pets: 'NONE' | 'OK' };
  preferredCommuteMinutes: number | null;
  distanceKm: number | null;                     // to the student's chosen university
}

interface ListingMatchInput {
  listingVersion: number;
  status: ListingStatus;
  totalMonthlyCost: number;                       // rent + mandatory charges + utility estimate
  availability: { from: string; to: string | null; minMonths: number; maxMonths: number | null };
  householdLifestyle: Partial<Record<LifestyleItem, Likert>>;
  householdSocial: Partial<Record<SocialItem, Likert>>;
  requestedAssistance: { level: AssistanceLevel; weeklyHours: number /* 0..6 */; categories: AssistanceCategory[] };
  softRules: HouseRuleKey[];                      // rules the student must accept/consider
  smokingInHousehold: 'NONE' | 'OUTSIDE' | 'INSIDE';
  petsInHousehold: boolean;
  householdConstraints: HouseholdConstraint[];    // generic; gender type disabled (ADR-0001 D3)
}

type LifestyleItem = 'sleepSchedule' | 'noiseLevel' | 'guestFrequency' | 'tidiness';
type SocialItem    = 'interactionLevel' | 'sharedMeals';
```

No input field exists for age, gender, nationality, religion, ethnicity, health or disability. This is the primary fairness guarantee and is enforced by the schema.

### 2.2 Output

```ts
interface MatchResult {
  modelVersion: string;
  eligible: boolean;
  ineligibleReasons: ReasonCode[];                // non-empty iff eligible === false
  score: number | null;                           // 0..1, 4 decimals; null if ineligible
  confidence: number | null;                      // 0..1
  band: 'STRONG' | 'GOOD' | 'MODERATE' | 'LIMITED' | 'INSUFFICIENT_INFORMATION' | null;
  dimensions: DimensionResult[];                  // fixed order
  reasons: Explanation[];                         // positive, sorted by weighted contribution desc
  differences: Explanation[];                     // negative, sorted by weighted loss desc
  missing: MissingField[];
}

interface DimensionResult { key: DimensionKey; weight: number; available: boolean; value: number | null; }
interface Explanation    { code: ReasonCode; dimension: DimensionKey; params?: Record<string, number | string>; }
```

Explanations contain **codes and parameters only**; human-readable text comes from i18n keys (e.g. `match.reason.BUDGET_WITHIN`).

## 3. Stage 1 — Eligibility (hard constraints)

Evaluated in this order; **all** failing conditions are collected (no short-circuit) so the UI can explain every blocker.

| # | Condition | Fail code |
|---|---|---|
| E1 | `listing.status === 'PUBLISHED'` | `LISTING_NOT_AVAILABLE` |
| E2 | Date overlap ≥ `max(listing.minMonths, 1)` calendar months, where the student window is `[moveIn, moveIn + desiredMonths)`, the listing window is `[from, to]` (`to` inclusive, open-ended when null), and the overlap is capped at `maxMonths` from its start (skipped if student dates missing). Month arithmetic is calendar-based with end-of-month clamping (31 Jan + 1 month = 28/29 Feb). | `DATES_DO_NOT_OVERLAP` |
| E3 | `student.assistance.maxWeeklyHours ≥ listing.requestedAssistance.weeklyHours` (skipped if student assistance missing → reported as missing) | `ASSISTANCE_HOURS_EXCEEDED` |
| E4 | `listing.requestedAssistance.categories ⊆ student.assistance.categories` | `ASSISTANCE_CATEGORY_NOT_OFFERED` |
| E5 | Smoking: student `NEVER` ⇒ household `NONE`; student `OUTSIDE_OK` ⇒ household ≠ `INSIDE` | `SMOKING_CONFLICT` |
| E6 | Pets: student `NONE` ⇒ `!petsInHousehold` | `PETS_CONFLICT` |
| E7 | Budget, only if `budget.mandatory`: `totalMonthlyCost ≤ maxMonthlyTotal` | `OVER_MANDATORY_BUDGET` |
| E8 | Every `HouseholdConstraint` satisfied. v0 has one kind, `MANDATORY_RULE`: a house rule the host marked non-negotiable. It fails only when the student explicitly declined the rule; an unanswered rule is reported as missing information (`HOUSE_RULE_ANSWERS`). No gender-based kind exists (ADR-0001 D3). | `MANDATORY_RULE_NOT_ACCEPTED` |

Verification status is **not** an eligibility condition for viewing a match; it gates actions (applying) in the Applications module. A high score can never override Stage 1.

## 4. Stage 2 — Scoring

### 4.1 Formula

For dimensions `d` with weight `w_d`, availability `c_d ∈ {0,1}` and value `s_d ∈ [0,1]`:

```
score      = Σ (w_d · c_d · s_d) / Σ (w_d · c_d)
confidence = Σ (w_d · c_d) / Σ w_d
```

If `Σ (w_d · c_d) = 0`, then `score = null` and `band = INSUFFICIENT_INFORMATION`.

Missing data **does not penalize** the score; it lowers confidence. This prevents users with partial profiles from being ranked as "bad matches" while still preventing overconfident labels.

### 4.2 Dimensions and value functions

Ordinal similarity for a Likert pair: `sim(a, b) = 1 − |a − b| / 4`.

| Key | Weight | `c_d = 1` when | `s_d` |
|---|---|---|---|
| `lifestyle` | 25 | ≥ 2 items answered by both sides | mean of `sim` over items answered by both |
| `social` | 15 | ≥ 1 item answered by both | mean of `sim` over shared items |
| `assistance` | 20 | student assistance present | `requested = 0` → 1.0; `offered ≥ requested + 1` → 1.0; `offered = requested` → 0.8 (at capacity) |
| `houseRules` | 15 | always (listing data) | no soft rules → 1.0; else `accepted / softRules.length`, where unanswered rules count as not accepted **and** are listed in `missing` |
| `budget` | 10 | `maxMonthlyTotal` present | `C ≤ B` → 1; `B < C ≤ 1.15B` → `1 − (C − B)/(0.15B)`; `C > 1.15B` → 0 |
| `commute` | 10 | `distanceKm` and `preferredCommuteMinutes` present | `t = 5 + 2.5 · distanceKm` (estimated minutes, labeled "estimate"); `t ≤ p` → 1; `p < t < 2p` → `1 − (t − p)/p`; `t ≥ 2p` → 0 |
| `duration` | 5 | student dates present | `min(1, overlapDays / desiredDays)` (measured in days for precision; shown to users in months) |

Weights sum to 100 and are stored as integers in the model config; the engine normalizes.

### 4.3 Bands

| Condition (evaluated top-down) | Band |
|---|---|
| `confidence < 0.60` | INSUFFICIENT_INFORMATION |
| `score ≥ 0.80` | STRONG |
| `score ≥ 0.65` | GOOD |
| `score ≥ 0.50` | MODERATE |
| otherwise | LIMITED |

### 4.4 Rationale for v0 weights

Two earlier proposals (25/25/15/15/10/10 and 30/25/15/15/10/5) allocated 20–25 % to budget and availability. In this design both are primarily handled by Stage 1 (dates always; budget when mandatory), so after filtering their remaining variance is small. v0 moves weight to dimensions that actually differentiate eligible pairs (lifestyle, social expectations, house rules) while keeping assistance high because a mismatch there is the most likely source of conflict.

These weights are **hypotheses**. Phase 8 includes a sensitivity analysis (§8.3) and the weights must be revisited with user research before any production use.

## 5. Explanations

| Dimension | Reason (s_d ≥ 0.8) | Difference (s_d < 0.6) |
|---|---|---|
| lifestyle | `LIFESTYLE_SIMILAR` (+ list of matching items) | `LIFESTYLE_ITEM_DIFFERS` (+ `item`) for each item with `sim ≤ 0.5`, **even when the dimension as a whole fits well**: one large gap is worth raising at the first meeting |
| social | `SOCIAL_EXPECTATIONS_ALIGNED` | `SOCIAL_ITEM_DIFFERS` (+ `item`), same per-item rule as lifestyle |
| assistance | `ASSISTANCE_COMFORTABLE` / `COMPANIONSHIP_ONLY` | `ASSISTANCE_AT_CAPACITY` (shown as neutral note when 0.8) |
| houseRules | `HOUSE_RULES_ACCEPTED` | `HOUSE_RULES_NOT_ACCEPTED` (+ rule keys) |
| budget | `BUDGET_WITHIN` (+ headroom amount) | `BUDGET_ABOVE` (+ difference amount) |
| commute | `COMMUTE_WITHIN_PREFERENCE` (+ est. minutes) | `COMMUTE_LONGER` (+ est. minutes) |
| duration | `DURATION_FULLY_COVERED` | `DURATION_PARTIAL` (+ months covered) |

Ordering: reasons by `w_d · s_d` descending; differences by `w_d · (1 − s_d)` descending; ties by fixed dimension order (table order above). UI shows at most 5 reasons, 3 differences, and all missing fields.

## 6. Ranking

Search "Best match" ordering (eligible results only):

1. `band` rank (STRONG > GOOD > MODERATE > LIMITED > INSUFFICIENT_INFORMATION)
2. `score` descending
3. `confidence` descending
4. `listing.publishedAt` descending
5. `listing.id` ascending

Sorting by band first prevents a 0.81 vs 0.79 difference from being over-interpreted inside the UI while remaining deterministic.

## 7. Versioning and persistence

```json
{
  "version": "2026.12-v0",
  "weights": { "lifestyle": 25, "social": 15, "assistance": 20, "houseRules": 15, "budget": 10, "commute": 10, "duration": 5 },
  "bands": { "minConfidence": 0.6, "strong": 0.8, "good": 0.65, "moderate": 0.5 },
  "budgetTolerance": 0.15,
  "commute": { "baseMinutes": 5, "minutesPerKm": 2.5 },
  "likertScale": 5,
  "minLifestyleItems": 2
}
```

- Stored in `CompatibilityModelVersion` (immutable rows; exactly one `isActive`).
- `CompatibilityResult` is cached with key `(studentProfileVersion, listingVersion, modelVersion, distanceBucket)`; any profile/listing edit increments its version and invalidates the cache implicitly.
- Scores are stored with 4 decimals. The UI never shows more than the band on cards and an integer rounded to the nearest 5 on the detail panel, labeled "preference fit indicator".

## 8. Worked examples

### 8.1 Full profile

| Dimension | Inputs | s_d |
|---|---|---|
| lifestyle | student [4,3,2,4], household [3,3,1,5] → sims 0.75, 1, 0.75, 0.75 | 0.8125 |
| social | student [3,4], household [4,4] → 0.75, 1 | 0.875 |
| assistance | requested 3 h, offered 4 h | 1.0 |
| houseRules | 4 of 5 accepted | 0.8 |
| budget | C = 7 500, B = 8 000 | 1.0 |
| commute | 12 km → t = 35 min, p = 30 | 0.8333 |
| duration | desired 1 Feb – 1 Dec 2027 (303 days), available until 31 Oct (overlap 273 days) | 0.9010 |

`score = (25·0.8125 + 15·0.875 + 20·1 + 15·0.8 + 10·1 + 10·0.8333 + 5·0.9010) / 100 = 0.8828` → confidence 1.0 → **STRONG**.

(The Phase 2 draft used a month ratio of 0.9 and got 0.8827; the implementation measures days, giving 0.8828. Verified by `test/worked-examples.test.ts`, which recomputes the value independently.)

### 8.2 Missing commute data

Same as 8.1 without `distanceKm`: `score = 79.94 / 90 = 0.8882`, `confidence = 0.90` → **STRONG**, with `missing: [UNIVERSITY_LOCATION]`.

## 9. Test plan (Phase 8)

### 9.1 Scenario tests (table-driven)

| # | Scenario | Expected |
|---|---|---|
| T1 | Fully compatible profiles | eligible, STRONG, ≥ 3 reasons, no missing |
| T2 | Smoking conflict | ineligible, `SMOKING_CONFLICT`, score null |
| T3 | Multiple hard failures | all codes returned (no short-circuit) |
| T4 | Missing lifestyle & social | confidence 0.60 → band computed; one more missing → INSUFFICIENT_INFORMATION |
| T5 | Brand-new student (only budget) | INSUFFICIENT_INFORMATION |
| T6 | Conflicting preferences (all Likert diffs = 4) | lifestyle 0, social 0, LIMITED or MODERATE depending on other dims, differences listed |
| T7 | Non-overlapping availability | `DATES_DO_NOT_OVERLAP` |
| T8 | Assistance hours exceeded / category missing | respective codes |
| T9 | Budget 10 % over, non-mandatory | eligible, budget s = 0.3333, `BUDGET_ABOVE` |
| T10 | Budget over, mandatory | `OVER_MANDATORY_BUDGET` |
| T11 | Equal scores | ordering follows §6 tie-breakers |
| T12 | Model version change | same inputs + new config → result carries new version; old config still reproduces old result |
| T13 | Companionship only (0 h) | assistance 1.0, `COMPANIONSHIP_ONLY` reason |
| T14 | Listing PAUSED | `LISTING_NOT_AVAILABLE` |

### 9.2 Property-based tests (fast-check)

- `0 ≤ score ≤ 1` and `0 ≤ confidence ≤ 1` for all generated inputs.
- Determinism: `evaluate(x) deepEquals evaluate(x)` and JSON output identical.
- `eligible === false ⇔ score === null && ineligibleReasons.length > 0`.
- Monotonicity: lowering `totalMonthlyCost` never lowers the budget value; increasing student offered hours never lowers the assistance value.
- Missing data never decreases `score` relative to the same profile with that dimension at its minimum value.

### 9.3 Sensitivity analysis

For seed data, perturb each weight by ±5 (renormalized) and report Kendall's τ between rankings. A weight whose perturbation changes the top-5 ordering for > 30 % of students is flagged for review. Results are reported as measured values in `docs/matching/sensitivity-report.md`.

## 10. Known limitations

- Commute is a straight-line distance heuristic, not a routing estimate.
- Likert similarity assumes equal spacing between answers.
- Weights are not derived from outcome data; none exists yet.
- The engine does not consider host preferences beyond stated household data (e.g., preferred field of study is deliberately excluded to avoid proxy discrimination).

## 11. Implementation notes (v0.1.0)

- Package: `packages/matching`, public API `evaluate`, `rankByBestMatch`, `MODEL_V0`, `assertValidConfig`, types.
- Inputs are re-validated inside the engine (`validate.ts`) even though the API will validate with Zod first: assistance hours 0–6, hours consistent with the chosen level, categories from the allowed catalog only (excluded care tasks are rejected), Likert 1–5, valid calendar dates.
- Scores, confidences and dimension values are rounded to 4 decimals before banding, so the stored number and the band always agree.
- Tests: 52 (scenarios T1–T14 plus extra cases, worked examples, units, and 7 property-based tests at 2 000 random cases each with fast-check). Line coverage 96.4 %, function coverage 100 % (measured with `pnpm test:coverage`).

## 12. Alternatives considered

Lexicographic ordering, constraint-satisfaction penalties, Gale–Shapley stable matching (candidate for future institutional batch placement), collaborative filtering/ML and text embeddings were evaluated in the discovery report and rejected for v0 because of missing data, opacity, or a mismatch with a decentralized marketplace.
