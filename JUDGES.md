# Darar for Jira Service Management: judge guide

Darar turns crack-gauge readings that residents send through the Jira Service Management (JSM) portal into measured movement. It tracks how far the crack moved and how fast, and whether it moved across heavy rain. When a crack starts moving, Darar opens an engineer review with the evidence. When the engineer decides, every resident who reported that crack gets the decision.

It needs no AI model, Rovo, or Teamwork Graph. The only data that leaves Atlassian is the building's latitude and longitude, rounded to 2 decimals, sent to Open-Meteo for rainfall.

## Install (5 minutes)

1. Use a site with Jira Service Management. Create a service project from the **Facilities** template, or use any service project.
2. Open the installation link from the Devpost page, pick the site and accept. The app asks for:
   - Jira read/write
   - JSM requests and request types
   - app storage
   - access to `api.open-meteo.com` and `archive-api.open-meteo.com`
3. Go to **Apps > Darar > Settings**:
   - Pick the service project.
   - Click **Create "Gauge reading" request type**, or pick an existing request type.
   - In **Project settings > Request types**, drag "Gauge reading" into a portal group so residents can see it. This takes one click.
4. Click **Load sample building**.

## Try it (3 minutes)

1. **Needs attention** shows **G-07 Tower B stairwell** with an engineer review that is already open. This happened on import: the logbook shows the crack crossed the review line on **13 Jul 2026**, when it moved 0.6 mm across the 136.9 mm of rain on 5 Jul. Nobody had been told.
2. In the **Try it** box, open the portal form for **G-12**. Enter opening **1.1** and slip **0.0**, then submit.
   - Within seconds the request shows the **Crack gauge** panel and a reply. The reply gives the change since baseline and says the engineer has been asked to review it.
   - The new review work item appears on **Needs attention**.
3. Open the review work item. In the issue view, open **Darar crack evidence** from the Apps button. It shows:
   - opening and slip over time
   - rain days
   - the rule that fired
   - whether the thresholds are calibrated
4. Pick a decision, add a note, and click **Send decision and close review**. Every reporter of that gauge gets the decision as a reply on their request. The gauge is re-baselined at the reading the engineer reviewed.
5. Send another **Gauge reading** with **Steel bars showing** ticked. An urgent review opens at once, and the reply tells the resident to leave and call the emergency number.
6. Click **Run daily check now**. Overdue gauges get a reminder on their latest request. If heavy rain (64.5 mm or more) is forecast within 3 days, readers are asked for one reading before the rain and one after. On most December days the result is "none", which is correct.

## What residents see, and what they never see

| Residents see | Residents never see |
|---|---|
| The reading recorded | "safe", "stable" or "all clear" |
| The change since baseline (opening or closing, and slip) | A level on its own, presented as a verdict |
| The rate with its ± | |
| The rain it moved across | |
| Whether an engineer has been asked | |
| When the next reading is due | |
| The engineer's decision, with the engineer's name | |

The only safety statement anywhere is the engineer's.

## How the engine decides

The engine has four levels. Each one is named for the next step, never for the building's state.

| Level | Next reading | Triggered when (defaults) |
|---|---|---|
| Routine readings | 30 days | No change beyond the gauge's resolution (0.5 mm) |
| Closer watch | 7 days | Change of 0.5 mm or more, or a significant rate of 0.10 mm/week or more |
| Engineer review | 3 days | 1.0 mm or more, or 0.25 mm/week or more, or a 0.5 mm move across a heavy-rain day while on Closer watch |
| Urgent review | 1 day | 2.0 mm or more, or 0.50 mm/week or more, or acceleration of 2x or more, or danger reported |

How each measurement is worked out:
- **Opening and slip** are signed and judged separately. A closing crack is reported as closing.
- **The rate** is a least-squares fit over the last 56 days. It needs at least 4 readings spanning at least 21 days, and it counts only when it is at least twice its standard error.
- **A storm** is credited only when there is a reading within 7 days before it and one within 7 days after. The day is taken in the building's local time zone. Heavy rain means at least 64.5 mm in 24 hours (IMD).
- **Escalation** happens only when two readings in a row agree. A single reading of 2.0 mm or more escalates at once, marked *unconfirmed*. A danger report also escalates at once.
- **Going back down** is the engineer's decision. The engine never lowers a level on its own.

Thresholds are **illustrative defaults** until a named engineer sets them for each gauge (**Gauges** tab). Until then every gauge shows *"Uncalibrated defaults"*.

## Engine and service cases (49 automated tests, all passing)

Run them with `npm test` (Node 24, no extra dependencies):

| # | Case | Expected |
|---|---|---|
| 1 | Baseline only | Routine, no NaN in any output |
| 2 | 0.4 mm change | Routine (inside the gauge resolution) |
| 3 | 0.5 mm change | Closer watch |
| 4 | 1.0 mm opening | Engineer review |
| 5 | Crack closes by 1.2 mm | Engineer review, worded "closed 1.2 mm" |
| 6 | Slip only, 1.1 mm | Engineer review, slip channel |
| 7 | 0.4, 0.4, 0.6 a week apart (the structural engineer's noise case) | Never reaches Engineer review |
| 8 | 3 readings, or 4 readings over 9 days | No rate |
| 9 | Steady creep of 0.3 mm/week | Engineer review at 1.2 mm, Urgent past 2.0 mm |
| 10 | 0.5 mm/week, significant | Urgent review on rate alone |
| 11 | Monsoon opening of 0.6 mm, then closing | Never asks for Engineer review |
| 12 | 0.6 mm across 136.9 mm of rain on 5 Jul 2026 | Closer watch lifted to Engineer review; the storm is named |
| 13 | Readings 20 days before the storm | Storm not blamed |
| 14 | Storm before the baseline | Ignored |
| 15 | Same jump across 4 Jul (78.1 mm) and 5 Jul (136.9 mm) | Credited to 5 Jul |
| 16 | Per-gauge engineer thresholds | Override the defaults |
| 17 | Engineer re-baselines | Earlier readings stop counting |
| 18 | Danger ticked | Urgent review at once |
| 19 | One escalating reading | Waits for a confirming reading |
| 20 | A single 2.4 mm jump | Urgent review, unconfirmed |
| 21 | Trigger and portal panel both score one request | One reading, one reply |
| 22 | "0,8" and "0.8 mm" typed | Read as 0.8; anything else gets a re-read reply |
| 23 | Open-Meteo down | Still answers: "Rainfall data was unavailable" |
| 24 | Sample building replay | G-07 crossed the review line on 13 Jul 2026; G-12 opens a review on the try-it reading, on any later date |

The tests also cover the IST day boundary, ISO date keys, overdue reminders sent once, the forecast request sent once, and re-read replies sent once.

## Data honesty

- **Sample building.** Its readings are **sample data**, labelled as such on screen. Its rainfall is **real Open-Meteo data** for Mumbai (19.08, 72.88), June to December 2026. Every level and the July escalation come from replaying the engine over those readings; none are fixtures.
- **Timestamps.** Jira can't back-date anything, so logbook readings carry their own observed dates in app storage. Portal readings use the request's created time.
- **Readings and photos.** Readings are typed by people from a physical tell-tale gauge. The photo is a normal JSM attachment for the engineer to check.

## Where it came from

The engine is ported from our own Darar prototype, built in November 2026 for the Techfest IIT Bombay x AWS hackathon (github.com/Daryl-69/kadar-aws-iitb, Python). It was rebuilt for Forge in December 2026 with these fixes, prompted by a structural engineer's critique:
- opening and slip are now signed and judged separately
- the resolution dead band now applies to decisions, not to individual readings
- the rate now comes with its standard error
- storms only count when there are readings close to them
- thresholds can be set per gauge
- a single urgent-sized reading escalates at once, marked unconfirmed
- the engineer can re-baseline a gauge

The Forge app itself is new.

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
