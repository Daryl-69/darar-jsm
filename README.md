# Darar for Jira Service Management

**Crack-detection apps ask whether there's a crack. Darar asks whether it's moving, and how fast.**

Darar is an Atlassian Forge app for facilities teams that run buildings on Jira Service Management (JSM). Residents and caretakers read a cheap tell-tale gauge and send the reading through the JSM portal. Darar then:
- turns each reading into movement since baseline, rate and response to heavy rain
- replies to the resident with facts
- opens an engineer review with the evidence
- sends the engineer's decision back to everyone who reported that crack

Built for [Atlassian Codegeist 2026](https://codegeist2026.devpost.com), category **Apps for Specialized Industries**.

![test](https://github.com/Daryl-69/darar-jsm/actions/workflows/test.yml/badge.svg) ![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC) ![Node](https://img.shields.io/badge/node-%3E%3D24.22-339933)

> [!WARNING]
> **Status (22 Dec 2026):** the engine and service logic are complete, and 49 automated tests pass. The Forge app has **not yet been deployed or tested on a live Atlassian site**. To finish deployment and submission, follow [docs/HANDOFF.md](docs/HANDOFF.md) ([PDF](docs/Darar-handoff.pdf)).

**Judges:** start with [JUDGES.md](JUDGES.md). It covers installing, a 3-minute test and the 49-case engine table.

## Quick start

**Prerequisites**
- Node.js 24.22.1 or newer (Forge CLI 15+ refuses older versions)
- An Atlassian site with Jira Service Management
- The Forge CLI and an Atlassian API token

```bash
npm install -g @forge/cli
forge login

git clone https://github.com/Daryl-69/darar-jsm.git
cd darar-jsm
npm install
npm test                  # 49 tests, no Atlassian access needed

forge register            # writes your app id into manifest.yml
forge deploy
forge install --site <your-site>.atlassian.net --product jira
```

Then, in Jira, open **Apps > Darar > Settings**:
1. Pick a service project (the **Facilities** template fits).
2. Create the **Gauge reading** request type and add it to a portal group.
3. Click **Load sample building**.

## Features

- **Portal reading form.** An app panel on the JSM request form takes gauge, opening and slip, plus a **Report danger now** checklist. It needs no custom fields and preselects the gauge from the QR link (`?gauge=G-07`).
- **Movement engine** (`src/engine/risk.js`):
  - opening and slip are signed and judged separately, against a 0.5 mm resolution dead band
  - the least-squares rate comes with its standard error
  - acceleration is measured against the previous month
  - movement across IMD heavy-rain days (64.5 mm or more in 24 h) counts only when there are readings within 7 days either side
  - an escalation needs two agreeing readings
- **Facts-only replies.** Residents get the reading, the change, the rate ±, the rain context and the next due date as a JSM public comment. Replies never say "safe" or "stable".
- **Engineer review.** On a confirmed move Darar opens a linked work item with priority set from the level. The **Darar crack evidence** issue panel shows the charts, the rule, the thresholds and the readings table.
- **Decision back to residents.** The engineer picks keep reading, repair, restrict access or vacate. Every reporter of that gauge gets the decision, and the gauge is re-baselined at the reviewed reading.
- **Daily check.** It sends reminders on overdue gauges and requests readings before and after heavy rain forecast in the next 3 days. A **Run daily check now** button runs it on demand.
- **Needs attention page.** The facilities lead sees what is moving and what is overdue first.
- **Load sample building.** Four gauges with a logbook since 1 Jun 2026 are replayed against real Mumbai rainfall. G-07 turns out to have crossed the review line on 13 Jul 2026.
- **Per-gauge thresholds.** An engineer can set them, and they show as "Set by …". Until then the gauge shows "Uncalibrated defaults".

## Configuration

There are no environment variables. Everything is set on the Darar page (**Settings** and **Gauges** tabs):

| Setting | Required | Default | Description |
|---|---|---|---|
| Service project | Yes | none | The JSM project whose portal residents use |
| Request type | Yes | none | The "Gauge reading" request type (created by the app or by hand) |
| Building latitude / longitude | For rainfall | Sample: 19.08, 72.88 | Sent to Open-Meteo, rounded to 2 decimals |
| Emergency number | No | `112` | Shown to residents who report danger |
| Gauge thresholds | No | Uncalibrated defaults | Engineer review / urgent change in mm, plus the engineer's name |

Egress (`manifest.yml`): `api.open-meteo.com`, `archive-api.open-meteo.com`. Nothing else leaves Atlassian. See [PRIVACY.md](PRIVACY.md).

## Usage example

1. After **Load sample building**, open the portal form from the **Try it** box. It links to gauge G-12.
2. Enter opening `1.1`, slip `0.0` and submit.
3. The request gets a reply that says the crack has opened past the review line and the structural engineer has been asked. A review work item appears on **Needs attention**.
4. On the review work item, open **Apps > Darar crack evidence**, choose a decision and click **Send decision and close review**.

## Project structure

```
manifest.yml            Forge modules, scopes, egress
src/
  engine/risk.js        movement, rate, rain, debounce (pure)
  engine/rain.js        Open-Meteo archive and forecast
  score.js              scores one portal reading (trigger + portal panel)
  text.js               every sentence residents and engineers read
  jira.js               Jira / JSM REST adapters
  store.js              Forge KVS storage, atomic claim
  sample.js             sample building logbook replay
  daily.js              reminders and rain requests
  index.js              resolvers, trigger, scheduled trigger
  frontend/             UI Kit: createPanel, detailPanel, issuePanel, page
test/                   node:test suites + real Open-Meteo fixture
docs/                   HANDOFF.md (+ PDF), implementation plan
submission/             Devpost text, video script
print/gauge.svg         printable demo gauge and QR stickers
```

## Development and testing

```bash
npm test                          # engine, rain, scoring, sample, daily: 49 tests
forge lint                        # manifest and code checks (needs forge login)
forge deploy && forge install --upgrade --site <your-site>.atlassian.net --product jira
forge logs -e development --since 15m
```

The tests need no Atlassian access. They use in-memory fakes and a recorded Open-Meteo response (`test/fixtures/openmeteo-mumbai-2026.json`).

## Origin and honesty notes

- **Origin of the engine.** It is ported from our Darar prototype, built for Techfest IIT Bombay x AWS in November 2026 ([kadar-aws-iitb](https://github.com/Daryl-69/kadar-aws-iitb)). It was then fixed after a structural engineer's critique: signed channels, a dead band on decisions, rate error, storm pairing, per-gauge thresholds and re-baselining. The Forge app is new.
- **Thresholds.** They are illustrative until a structural engineer sets them. Darar is a crack-monitoring logbook, not a structural assessment.
- **Sample data.** The sample building's readings are sample data; its rainfall is real Open-Meteo data.

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).

## Contributing and license

Issues and pull requests are welcome; see [SUPPORT.md](SUPPORT.md). Released under the [MIT License](LICENSE).
