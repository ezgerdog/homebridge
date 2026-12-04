# ADR-0002: Turkish and English Both Ship in the MVP

- **Status:** Accepted (owner request, 2026-12-02)
- **Amends:** ADR-0001 D2, which had moved the Turkish translation to Version 1
- **Date:** 2026-12-02

## Context

Turkey is the intended first market, and one of the two primary user groups is older homeowners. Many of them will not use an English-only interface, so a Turkish interface is part of the core journey, not a later enhancement. The owner asked for TR/EN to be a user-selectable option.

## Decision

1. **Both `en` and `tr` are complete in the MVP.** No screen ships with untranslated strings in either language.
2. **English remains the source language** for code, keys, documentation and fallback.
3. **Language selection:**
   - First visit: use the browser's `Accept-Language` (Turkish → `tr`, anything else → `en`).
   - Explicit choice: a language switcher is always visible (header on public pages, Settings and header in the apps). The choice persists in a cookie for visitors and in `User.locale` for signed-in users.
   - Public pages use locale-prefixed URLs (`/tr/...`, `/en/...`) so each language is linkable and indexable.
4. **Accessibility:** the `<html lang>` attribute always matches the active locale so screen readers use the correct pronunciation. Language switcher buttons carry their own `lang` attribute ("English", "Türkçe") and are never translated.
5. **Turkish-specific engineering rules:**
   - Case conversion uses locale-aware APIs (`toLocaleUpperCase('tr')`), because `i/İ` and `ı/I` differ from English.
   - Sorting uses `Intl.Collator('tr')`.
   - **Search normalizes Turkish characters**, so "Kadikoy" matches "Kadıköy" and "ogrenci" matches "öğrenci" (store a folded search column in PostgreSQL; `unaccent` alone does not fold `ı` → `i`).
   - Dates, numbers and currency are formatted with `Intl` (`tr-TR`: `₺7.500`, `1 Şubat 2027`). They are never concatenated by hand.
   - Messages use ICU syntax with variables. Grammatical suffixes that depend on a name (e.g. "Ayşe'ye", "Mehmet'e") are avoided in templates by phrasing sentences so that the variable needs no suffix.
6. **Layout:** Turkish text runs roughly 20–30% longer than English. Components must wrap rather than truncate or overflow; no fixed-width text containers. Every visual check runs in both languages.
7. **Enforcement:** CI fails if the locale files have different keys, or if a key used in code is missing. This already works in the prototype build (`design/scripts/build_preview.py`); in Phase 5 the same check moves to the Next.js app (planned library: `next-intl`, to be confirmed in Phase 4).

## Consequences

- Translation becomes part of the definition of done for every user-facing story.
- Legal pages (privacy, terms) need Turkish versions. These remain "prototype draft — not legally reviewed" in both languages.
- Seed/demo data is written in both languages where it is user-visible (listing titles and descriptions get `tr` and `en` fields in demo data only; real user content is shown in the language the user wrote it in, with no machine translation in the MVP).
