# Devpost submission draft (humanize before pasting)

**Name:** Darar: crack monitoring for Jira Service Management
**Tagline:** Crack-detection apps ask whether there's a crack. Darar asks whether it's moving, and how fast.
**Category:** Apps for Specialized Industries
**Bonus:** Best Marketplace published app, only if the listing is submitted. Otherwise none.
**Video:** <YouTube link, public>
**Installation link:** <Developer console > Distribution > Sharing link>
**Repo:** <GitHub link>

## Inspiration
Old buildings usually warn before they fail. A crack opens a little more each monsoon, and the residents notice. Someone fills it, the ticket closes, and the history goes with it.

In India, collapsing structures of all kinds killed 8,756 people from 2018 to 2022 (NCRB). In Mumbai in 2025, 77 of the 134 buildings rated most dangerous (C1) were still occupied. At Surfside in 2021, an engineering report had warned of major structural damage three years before the collapse. Detection is rarely the gap. What fails is getting the warning to an engineer, with the evidence attached, and getting the answer back to the people inside.

In November we built Darar for housing societies. It pairs a Rs 300 (about $4) tell-tale gauge that anyone can read with rules that track how far a crack moves, how fast, and whether it moves after heavy rain. Facilities teams already run their buildings on Jira Service Management, so we rebuilt Darar on Forge and put it where their work is.

## What it does
1. **Read.** Each crack the engineer wants watched gets a gauge and a QR sticker. The QR code opens the JSM portal form, where the resident enters opening and slip in millimetres and attaches a photo. A "Report danger now" checklist sits at the top of the form.
2. **Score.** Darar works out the change since baseline (opening and slip separately), the rate with its ± error, acceleration, and the change across heavy-rain days. Rainfall comes from real Open-Meteo data for the building.
3. **Reply with facts.** The resident gets a reply on their request within seconds, delivered by JSM's own notifications. The reply never says "safe" or "stable".
4. **Escalate with evidence.** Once a move is confirmed, Darar opens an engineer review. The review is linked to every reading and report for that crack, with charts, the rule that fired, and the engineer's thresholds or an "Uncalibrated defaults" badge.
5. **Close the loop.** The engineer records a decision (keep reading, repair, restrict access or vacate). Darar sends it to everyone who reported the crack and re-baselines the gauge.
6. **Chase.** A daily check reminds overdue readers. When heavy rain is forecast, it asks for one reading before the rain and one after.
7. **Needs attention.** The facilities lead's first screen shows only what needs action.

## How we built it
- **Forge modules:**
  - `jiraServiceManagement:portalRequestCreatePropertyPanel` draws the reading form and saves it as a request property, so no custom fields are needed.
  - `jiraServiceManagement:portalRequestDetailPanel` is the resident's view, open to customer accounts.
  - `jira:issuePanel` holds the engineer's evidence and decision.
  - `jira:globalPage` holds Needs attention, Gauges and Settings.
  - A `trigger` on `avi:jira:created:issue` scores each reading, and a daily `scheduledTrigger` runs the reminders.
  - Forge storage uses an atomic claim (`keyPolicy: FAIL_IF_EXISTS`), so the trigger and the portal panel never score the same reading twice.
- **Replies:** JSM public comments, so JSM notifies residents. The engineer's review is a linked Jira work item with priority set from the level.
- **Rainfall:** Open-Meteo archive and forecast through Forge egress. Only the building's coordinates, rounded to 2 decimals, leave Atlassian.
- **Engine:** pure JavaScript with 48 tests (node:test). We ported it from our Python prototype, then fixed it after a structural engineer's critique:
  - opening and slip are signed and judged separately
  - the dead band applies to decisions, not readings
  - a rate needs 4 readings over 21 days and has to beat its own error
  - a storm is credited only when there are readings close to it
  - thresholds are set per gauge
  - one urgent-sized reading escalates at once, marked unconfirmed
- **No AI model and no Rovo needed.** The same numbers always give the same answer, and every level shows its working.

## Challenges
- **Getting readings off the portal.** No REST endpoint can put custom fields on a portal form, so the form is an app panel that saves the values with the request.
- **History with real dates.** Jira can't back-date anything, so logbook readings carry their own observed dates.
- **Liability.** The answer was wording: residents get facts and the engineer's named decision, never a safety verdict.
- **Seasons and noise.** Cracks open and close with the monsoon, and two people read the same gauge half a millimetre apart. The rate's standard error and the resolution dead band stop that from calling the engineer.

## Accomplishments
- **A missed warning in the logbook.** When we imported a sample logbook, Darar found a crack that had crossed the review line on 13 Jul 2026, across 136.9 mm of rain, and nobody had been told.
- **It works on a judge's own numbers.** Type any reading and you get a different, explainable answer.

## What's next
- An engineer sign-off flow for thresholds
- Portfolios of many buildings
- Darar's camera reader as an optional plug-in
- Replies in Hindi and Marathi
- A Marketplace listing for facilities teams

## How it meets the technology requirement
Darar is built entirely on Forge. It integrates with Jira Service Management (portal modules, customer requests, request types, public comments) and with Jira (work items, links, priorities, transitions, issue panel, global page). It uses Forge storage and Forge triggers. It runs with no external backend; its only egress is to Open-Meteo, for rainfall.

**Disclosures:**
- The engine comes from our own Darar prototype (Techfest IIT Bombay x AWS, Nov 2026). The Forge app is new.
- The sample building's readings are sample data. Its rainfall is real Open-Meteo data.
- Weather data by Open-Meteo.com (CC BY 4.0).
