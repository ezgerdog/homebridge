# Homeshare research and product decisions

_Researched 2026-12-04. Sources are listed at the end. This document records what comparable programmes do and what HomeBridge takes from them. It is not legal advice: the legal status of a HomeBridge agreement under Turkish law (tenancy vs. licence, tax, insurance) still needs review by a lawyer before any real use._

## 1. What comparable programmes do

| Programme | Where | Help expected | Money | Trial | Who is involved |
| --- | --- | --- | --- | --- | --- |
| Homeshare UK network (Age UK, councils) | United Kingdom | About 10 h/week, companionship and practical help, **never personal care** | Room usually free; sharer pays a fixed share of bills; both pay a scheme fee | First 2–4 weeks or first month | Coordinator interviews, checks references, helps draft the agreement, monitors; **family can apply on the householder's behalf and join the interview** |
| Wohnen für Hilfe | Germany (30+ cities, run by Studierendenwerke/universities) | Rule of thumb: **1 hour of help per month per m²** (15 m² → 15 h/month); **care work excluded** | Student pays utilities, little or no rent | "Probewohnen" (trial stay) before the contract | Local office pre-selects with questionnaires and accompanies the pair |
| Cohabitation intergénérationnelle solidaire | France (ELAN law 2018, charter 2020) | "Menus services" listed in the contract | Freely agreed; **notice is one month by law** | Varies | Senior 60+, young person under 30; associations that sign the national charter |
| Nesterly | United States (city/state programmes: Boston, Nashville, Maine) | Reduced rent for agreed hours of household help | Platform-run | — | Background checks, guided conversations, written contract; cities offer help walking older adults through the application |
| "Evim Evin Olsun" | Bursa, Türkiye (Ministry of Family and Social Services, provincial office) | Not specified | Not specified | — | Announced as a planned pilot in Dec 2024 with a pilot application form |

### Recurring patterns

1. **Not care work.** Every programme excludes personal and nursing care. Homeshare is explicitly "not a care service".
2. **A cap on hours.** 10 h/week in the UK; about 3–4 h/week under the German m² rule for a typical room.
3. **Trial period first.** 2–4 weeks in the UK; trial living in Germany.
4. **A human in the loop.** A coordinator matches, mediates and reviews, typically at 1, 3, 6 and 12 months.
5. **Family involvement.** Applications by family members are normal; family can attend the first meeting and agree the tasks.
6. **Agreement topics.** The UK model agreement covers: trial and review, tasks and hours, household costs, house rules (smoking, alcohol, noise), guests, absences, shared spaces, privacy and room access, insurance, **gifts (inexpensive only) and wills (neither party may be a beneficiary)**, disputes, reviews (at least yearly), notice (7 days in the trial month, 30 days after) and how changes are approved.

## 2. Decisions for HomeBridge

| # | Decision | Why |
| --- | --- | --- |
| D1 | Keep the **6 h/week cap** (ADR-0001) and show a **suggested amount** from the room size using the German rule (m² ⇒ h/month, capped at 6 h/week). | Matches the lighter end of European practice; gives hosts a fair, explainable starting point. Requires `listing.room_size_m2`. |
| D2 | **No care work**, enforced in the product: the assistance categories stay limited to the seven non-care categories; the agreement and the listing form state what is excluded (personal care, nursing, medication, overnight caregiving, managing money). | Universal across programmes; keeps HomeBridge out of regulated care. |
| D3 | **Trial period** in every agreement (default 28 days, range 7–42), with **7 days' notice during the trial and 30 days after**. | UK model agreement; French law uses one month. |
| D4 | **Trusted contact ("yakın") accounts.** A family member or friend can be invited by the host (or invite the host), help fill in the profile, see applications and join messages, but **only the host can accept an application or an agreement**. Every action is audited and shows who did it. | Family involvement is standard; final say must stay with the older person. |
| D5 | **Assisted onboarding by partner coordinators** (municipality, university housing office, NGO). A coordinator can create a host profile during a phone call or visit, with the host's recorded consent, and runs check-ins. | Boston and UK practice; realistic for older users in Türkiye. |
| D6 | **Check-ins** at 1 week, 1, 3, 6 and 12 months: a one-tap "How is it going?" for both parties (and the trusted contact). "There is a problem" opens a support report to the coordinator. | UK monitoring practice, made lightweight. |
| D7 | **Printable agreement**: a large-type print/PDF view with both acceptances, timestamps and the content hash. | Older hosts often prefer paper; the hash ties the paper to the accepted version. |
| D8 | **Simplified host experience**: three main screens (Applications, Messages, Our agreement), larger type by default, plain-language labels. | Reduces cognitive load; WCAG 2.2 AA remains the floor. |
| D9 | **Safeguards against financial exploitation** in the agreement: only small gifts on traditional occasions, no involvement in wills, no access to bank cards or accounts, no loans between the parties. | UK model agreement covers gifts and wills; money is the main abuse risk. |

## 3. Agreement contents (Shared Living Agreement v2)

1. Parties, address area, room description and size
2. Start date, trial length, planned end date, notice periods
3. Money: monthly contribution, what bills it covers, deposit, payment day
4. Help: categories, hours per week (≤ 6), usual days/times, what is excluded
5. House rules: quiet hours, guests and overnight guests, smoking, alcohol, kitchen and laundry use, cleaning rota, shoes indoors, pets
6. Shared spaces and privacy: which rooms are shared; room entry only with notice except emergencies
7. Absences: telling each other about trips, late nights and exam periods
8. Safeguards: gifts, wills, money and cards, no care work
9. Insurance: each party insures their own belongings
10. Problems: talk first, then the coordinator, then a HomeBridge report; immediate ending for serious incidents
11. Reviews: end of trial, then at least every 6 months
12. Changes: a new version that both parties (and never the trusted contact alone) accept
13. Emergency contacts (trusted contact, coordinator)

## 4. Roadmap update

| Stage | Scope |
| --- | --- |
| R6 Onboarding | Student and host profile wizards; larger-type host mode; room size; consent texts |
| R7 Trusted contacts | Invitations, permissions, "acting on behalf of" in the UI and audit log |
| R8 Listings and matching | Listing form with suggested hours (D1), search, compatibility results from `packages/matching` |
| R9 Applications and messaging | Apply, intro meeting, conversation with safety notices |
| R10 Agreement v2 | Builder with the sections above, trial period and notice, printable view, change versions |
| R11 Coordinator console | Assisted onboarding, check-in schedule and alerts, report queue |

### Data model changes (to be added as new migrations)

- `listing.room_size_m2 smallint` (6–60)
- `user_role` gains `COORDINATOR`; new `trusted_contact (host_id, contact_user_id, relationship, permissions, status, invited_at, accepted_at, revoked_at)`
- `stay.status` gains `TRIAL`; `agreement` content gains `trialDays`, `noticeDaysTrial`, `noticeDaysAfter`
- `check_in (stay_id, due_at, user_id, answer, note, answered_at)`
- `audit_log.metadata.onBehalfOf` for actions by trusted contacts or coordinators

## Sources

- Homeshare UK, "How Homeshare works", "Getting support for others", FAQ and model homeshare agreement (homeshareuk.org)
- Age UK Oxfordshire, Homeshare information for householders and sharers (ageuk.org.uk)
- Leeds, York, Kirklees and Westmorland & Furness council Homeshare pages (gov.uk local authorities)
- Studierendenwerke and Universität zu Köln, "Wohnen für Hilfe" (studierendenwerke.de, hf.uni-koeln.de)
- Légifrance, Code de la construction et de l'habitation (cohabitation intergénérationnelle solidaire); Service-Public.fr; ANIL
- City of Boston, Intergenerational Homeshare pilot; Route Fifty on Nesterly and MaineHousing
- T.C. Aile ve Sosyal Hizmetler Bakanlığı Bursa İl Müdürlüğü, "Evim Evin Olsun Projesi" (aile.gov.tr)
