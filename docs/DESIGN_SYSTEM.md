# Porchlight — Design System v0.1

- **Phase:** 3.1 (tokens and core components)
- **Date:** 2026-12-02
- **Files:** `design/tokens/tokens.css`, `design/tokens/tokens.json`, `design/prototypes/components.css`, `design/prototypes/components.src.html`, `design/scripts/build_preview.py`
- **Preview:** `python3 design/scripts/build_preview.py` → open `design/dist/components.html`

> These are HTML design prototypes, not production frontend code. In Phase 5 the tokens move into the Tailwind theme, and components are rebuilt on shadcn/ui (Radix) primitives with the same visual rules.

## 1. Direction

Porchlight should feel **warm, calm and trustworthy**. It should not look like a luxury rental site or a care-service portal. The interface is quiet and disciplined so that two signature elements carry the brand:

1. **The bridge arc.** A shallow arch appears in the logo, under section dividers, and as the cut along the lower edge of every listing photo.
2. **The four-arch Compatibility ring.** The ring is split into four arches. The number of filled arches is the match band (Strong 4 → Limited 1); "Not enough information" shows four dashed arches. The ring never shows a percentage. A text label always sits beside it.

Everything else (cards, forms, tables) is deliberately plain: bordered surfaces without shadows, one radius per hierarchy level, no gradients, no decorative motion.

## 2. Color

| Role | Light | Dark | Rule |
|---|---|---|---|
| Ink / primary action | Navy 900 `#1E2844` | `#EEF0F6` | Text and the single primary action per view |
| Muted text | Navy 600 `#4E5A82` | `#A9B1C9` | Secondary text only, never for required information alone |
| Page | Navy 50 `#F4F5F8` | `#121A2E` | A cool navy-tinted page, deliberately not cream |
| Positive | Sage 600 `#2D7A5E` | `#6FC3A0` | Verified, matching, selected |
| Accent | Honey 500 `#F4A94E` | `#F4A94E` | **Fill only** on light surfaces (1.98:1 on white), always with ink text on top |
| Accent text | Honey 700 `#8F5A12` | `#F4A94E` | Safety notices, "differences" in explanations |
| Danger | Red 700 `#B3261E` | `#FF8A80` | Errors, destructive actions |

All text pairs meet WCAG AA (≥ 4.5:1). Control borders meet ≥ 3:1. Measured values are listed in `tokens.json`.

**Focus.** Light theme uses a 3px navy outline plus a decorative honey halo; dark theme uses a 3px honey outline. The outline alone always meets 3:1.

## 3. Typography

| Role | Typeface | Use |
|---|---|---|
| Display | DM Serif Display | Headings from 26px (`--text-xl`) up. Never below that size. |
| Body / UI | Atkinson Hyperlegible Next | All reading and interaction text; designed for low-vision legibility |
| Numeric | DM Mono (tabular) | Prices, dates, hours, counts, so that figures line up |

- Base size 17px, scale ratio 1.25 (14.9 / 15.9 / 17 / 21 / 26.6 / 33.2 / 41.5 / 52).
- The **Larger text** preference sets the base to 20px; the whole scale follows.
- Body line-height 1.55; measure ≤ 68ch.
- Sentence case everywhere. No all-caps labels, no eyebrow text above headings.
- Fonts load from Google Fonts in the prototype. Production will self-host them via `next/font`. (The screenshots taken in the sandbox rendered with fallback fonts because outbound font requests were blocked.)

## 4. Layout and shape

- 4px spacing base (`--space-1` … `--space-9`).
- Radius hierarchy: controls 6px, cards 14px, sheets/dialogs 22px, buttons/badges pill.
- Elevation: only overlays (dialogs, toasts, sticky mobile action bar) have shadows. Cards use a 1px border.
- Touch targets ≥ 44×44px; form controls are 48px tall.
- Mobile-first. Dialogs become bottom sheets below 600px.

## 5. Components (v0.1)

| Component | Variants / states | Accessibility notes |
|---|---|---|
| Button | primary, secondary, accent, ghost, danger, small; hover, active, focus, disabled, loading | Loading uses `aria-disabled` and keeps the label ("Sending application") |
| Text input / select | default, hover, invalid, with affix | Label above, hint before, error linked with `aria-describedby`; the currency affix is `aria-hidden` and stated in the label |
| Checkbox | — | Native input, 22px, full-row hit area |
| Choice card (radio) | default, checked, focus | Native radio under a styled card; used for assistance level and role selection |
| Stepper | done, current, upcoming | Progress written as "Step 3 of 6", track is decorative |
| Badge | verified, demo, pending, danger | Each badge names exactly what was checked; a disclosure explains it |
| Tag | — | Non-interactive |
| Compatibility ring + label | Strong, Good, Moderate, Limited, Not enough information | Ring is `aria-hidden`; the visible label carries the meaning |
| Match explanation panel | eligible, ineligible | Reasons / differences / missing as separate labelled lists; dimension bars are `role="img"` with text labels |
| Listing card | default, favourited, insufficient info, loading skeleton | Single stretched link plus a separate favourite toggle (`aria-pressed`), no nested interactive elements |
| Notice | safety, info, danger | Icon plus bold title; colour is never the only signal |
| Toast | — | Rendered into an `aria-live="polite"` region |
| Empty / error state | — | States what happened and gives one next action |
| Tabs | — | ARIA tabs pattern with roving tabindex, arrow/Home/End keys |
| Dialog | centred / bottom sheet | Native `<dialog>` with `showModal()` (focus trap and Esc built in) |
| Data table | — | `<caption>`, `scope="col"`, horizontal scroll container |

## 6. Languages (EN / TR)

English and Turkish ship together (ADR-0002).

- Strings live in `design/i18n/en.json` and `design/i18n/tr.json` (flat keys such as `band.4`, `btn.send`). In Phase 5 they move to the Next.js app's message files.
- In prototypes an element marked `data-i18n="key"` (with empty content) is filled at build time and swapped at runtime; `data-i18n-attr="aria-label:key"` translates attributes; `{{t:key}}` inserts a translatable span.
- The build fails on a missing key or when the two locale files differ.
- The language switcher shows each language in its own language ("English", "Türkçe") with a matching `lang` attribute. Switching updates `<html lang>`, the document title and every ARIA label.
- `?lang=tr` opens a prototype directly in Turkish.
- Turkish copy uses informal "sen" in the student and host apps, matching the warm, direct tone of the English copy. Legal and admin text will use formal "siz" (to be applied in Phase 3.2 screens).
- Turkish runs longer than English. Badges, buttons and tags wrap instead of overflowing; this was caught and fixed for the "Moderasyon tarafından durduruldu" badge at 390px.

## 7. Writing rules

- Buttons say what happens: "Send application", "Withdraw application", "Keep application".
- The same action keeps the same name through a flow (button "Send application" → toast "Application sent").
- Errors state the problem and the fix ("Choose a date from today onwards."). They don't apologise.
- Never use "safe", "guaranteed" or "trusted" for verification or matching.
- Demo content is always labelled as demo.

## 8. Verification performed

| Check | Result |
|---|---|
| axe-core 4.x, WCAG 2.0/2.1/2.2 A+AA rules, EN + TR, light + dark, 1280px + 390px | 0 violations in all eight runs; 1 "incomplete" item (₺ affix symbol, which is 5.62:1 and `aria-hidden`) |
| Language switch (headless Chrome) | Text, `<html lang>`, title, ARIA labels, favourite labels and toasts all switch both ways |
| Horizontal overflow at 390px with Larger text | None in EN or TR (`scrollWidth` = 390) after fixes |
| Visual review via headless Chrome screenshots | Fixed: unconstrained error icon, stretched panels, ring gaps too small to count, table escaping its scroll container |

Not yet done: manual screen-reader pass (VoiceOver/NVDA), manual keyboard walkthrough, testing with the real web fonts (including that all three typefaces render Turkish glyphs such as ğ, ş, ı, İ), and review of the Turkish copy by a native speaker other than the author.

## 9. Open design questions

1. The four-arch ring replaces the earlier ring concept from Phase 1, which could not be reviewed because those files were unavailable. If the old ring showed a percentage, this is an intentional change (ADR-0001 D4).
2. Listing photos are illustrated placeholders. Demo data will need either licensed photos or a consistent illustration set.
