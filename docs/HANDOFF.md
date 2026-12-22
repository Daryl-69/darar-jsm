# Darar for Codegeist 2026: handoff guide

**You are finishing and submitting this entry.** Everything you need is in this repo: https://github.com/Daryl-69/darar-jsm

| | |
|---|---|
| **Hackathon** | Atlassian Codegeist 2026, https://codegeist2026.devpost.com |
| **Deadline** | **Tue 22 Dec 2026, 12:00 PM Pacific = Wed 23 Dec, 1:30 AM IST.** Aim to submit by **12:30 AM IST**. Devpost gets slow near the end, and a submission can't be changed after the deadline. |
| **Category** | **Apps for Specialized Industries** |
| **Judges need** | 1) an installation link, 2) a demo video under 5 minutes, public on YouTube, 3) the Devpost form filled in |

## 1. What the app is (read this once)

Crack-detection apps ask "is there a crack?". **Darar asks "is it moving, and how fast?"**

1. A cheap tell-tale gauge is fixed across a crack. It has a QR sticker.
2. A resident scans the QR. The **Jira Service Management (JSM) portal** form opens. They type two numbers: *opening* and *slip*, in mm.
3. Darar works out how much the crack moved since baseline, how fast (with a ± error), and whether it moved across heavy rain. Rainfall is real data from Open-Meteo.
4. The resident gets a **reply with facts only**. It never says "safe".
5. When a move is confirmed, Darar opens an **engineer review** work item with charts and evidence.
6. The engineer picks a decision: keep reading, repair, restrict access or vacate. **Every resident who reported that crack gets it.**
7. A daily check chases overdue readings and asks for readings before and after forecast heavy rain.

**Where things are**

| Path | What it is |
|---|---|
| `src/engine/risk.js` | The crack engine (pure JS, tested) |
| `src/engine/rain.js` | Open-Meteo rainfall |
| `src/score.js` | Scores one portal reading; used by the trigger and the portal panel |
| `src/text.js` | Every sentence residents and engineers read |
| `src/jira.js` | Jira / JSM REST calls |
| `src/store.js` | Forge storage |
| `src/sample.js` | "Load sample building" |
| `src/daily.js` | Daily reminders and rain requests |
| `src/index.js` | All resolvers and the trigger handlers |
| `src/frontend/*.jsx` | The 4 screens (UI Kit). `createPanel` = portal form, `detailPanel` = resident's panel, `issuePanel` = engineer evidence, `page` = Darar page |
| `manifest.yml` | Forge modules, scopes, egress |
| `JUDGES.md` | Install and test guide for judges, with the 49-case table |
| `submission/devpost.md` | Text for the Devpost form |
| `submission/video-script.md` | The 4:30 video plan |
| `print/` | A printable gauge and sticker for the video |

**Status:**
- The engine and service logic are done and tested: `npm test` gives 49 passing.
- The Forge app code is written but **has not been deployed or tested on a live site yet. That is your first job.**

## 2. Set up your laptop (about 30 min)

1. Install **Node.js 24.22.1 or newer** from https://nodejs.org (the "24.x LTS" installer). Check: `node -v` shows v24.x. Forge CLI 15+ refuses older Node.
2. Install the Forge CLI:
   ```
   npm install -g @forge/cli
   forge --version          # 16.x
   forge settings set usage-analytics false
   ```
3. Atlassian login:
   1. Create an Atlassian account if you don't have one.
   2. Make an API token at https://id.atlassian.com/manage-profile/security/api-tokens.
   3. Run `forge login` and enter your email and the token.
4. A test site with Jira Service Management:
   - **Option A:** run `forge site provision`. It gives a 90-day demo site with Jira, JSM, Confluence and Rovo. Follow its prompts.
   - **Option B** (if A fails): make a free developer site at http://go.atlassian.com/cloud-dev and add Jira Service Management to it (free plan).
   - Note the site name: `something.atlassian.net`.
5. Get the code and run the tests:
   ```
   git clone https://github.com/Daryl-69/darar-jsm.git
   cd darar-jsm
   npm install
   npm test                 # expect: tests 49, pass 49
   ```

## 3. Deploy and install (about 20 min)

```
forge register            # name it "Darar". This writes YOUR app id into manifest.yml
forge lint                # fix anything it reports (see Troubleshooting)
forge deploy              # development environment
forge install --site something.atlassian.net --product jira
```

- Accept the permissions:
  - Jira read/write
  - JSM requests and request types
  - storage
  - egress to `api.open-meteo.com` and `archive-api.open-meteo.com`
- Commit the new app id: `git commit -am "Register app"`.
  - If you were added as a collaborator on `Daryl-69/darar-jsm`, push there.
  - Otherwise fork the repo on GitHub, push to your fork, and use **your fork's link** on Devpost.

## 4. Set up JSM on your site (about 10 min)

1. In Jira, go to **Projects > Create project > Service management > Facilities**. Any service project works; Facilities fits the story. Call it, for example, "Facilities" with key `FAC`.
2. Open **Apps > Darar** (top bar, Apps menu) **> Settings**:
   1. Pick the service project.
   2. Click **Create "Gauge reading" request type**.
      - If that button errors, create it by hand: **Project settings > Request types > Create request type**, name "Gauge reading", issue type Task.
      - Then pick it in the Darar settings dropdown.
   3. In **Project settings > Request types**, put "Gauge reading" into a portal group (for example "Get help"), so residents see it on the portal.
   4. Set the building name, latitude and longitude, or leave them for the sample.
3. Click **Load sample building**. You should see a message like: *"Sample building loaded: 4 gauges. G-07 had already crossed the review line on 13 Jul 2026; review FAC-1 opened."*

## 5. Hour-1 checks: do these before anything else (30 min max)

These are the parts nobody has tested live yet. Each has a fallback.

| # | Check | Pass looks like | If it fails |
|---|---|---|---|
| 1 | Portal form panel | Open the customer portal (Project > Channels > Customer portal > open). The **Gauge reading** form shows the Darar panel: "Report danger now" box, gauge picker, Opening, Slip. | Run `forge logs -e development --since 15m`. Make sure the app is installed on this site. If the panel never shows, ask Claude Code (section 10) to add the fallback: parse `G-12 opening 1.1 slip 0` from the request summary. |
| 2 | Reply reaches the resident | Submit **G-12, opening 1.1, slip 0.0**. Within about a minute (often seconds, when you open the request) the request shows the **Crack gauge** panel and a reply comment. The reply gives the change since baseline and says the engineer has been asked. | Check `forge logs` for `score FAC-x: ...`. If the comment call fails, `src/jira.js` `publicComment` already falls back to a platform comment. Look at the error text. |
| 3 | Review opened | **Needs attention** on the Darar page now lists G-12 with a review work item (for example FAC-3). | Logs. A common cause is that the project has no "Task" issue type; the code then uses the first non-subtask type. |
| 4 | Engineer panel | Open the review work item and click **Apps > Darar crack evidence**. You see a chart, rain bars and a table. Pick a decision, add a note, and click **Send decision and close review**. The resident's request gets the decision. | Logs. Charts need `@forge/react` 11.2+ (installed: 12.6). |
| 5 | Customer view | In a private window, log in as a **customer** (a second email you invite to the portal). Raise a Gauge reading. The reply and panel are visible to them. | Customers must be logged in; anonymous access isn't supported. |
| 6 | Rain | No "Rainfall data was unavailable" message after Load sample building. | Open-Meteo may be blocked; try again. The app still works without rain. |
| 7 | Danger | A Gauge reading with **Steel bars showing** ticked opens an **Urgent review** at once, and the reply says to leave and call 112. | Logs. |

**If something big fails, don't restart the idea.** Every fallback above is cheaper than a restart.

## 6. Production plus the installation link for judges (about 30 min)

```
forge deploy -e production
forge install -e production --site something.atlassian.net --product jira   # optional, for your own test
```

1. Open https://developer.atlassian.com/console/myapps and go to **Darar > Distribution**.
2. Enable **sharing**.
   - The privacy policy URL is `https://github.com/Daryl-69/darar-jsm/blob/main/PRIVACY.md`.
   - Data answers:
     - Data is stored in Forge storage and Jira.
     - Only the building's coordinates go to Open-Meteo.
     - No personal data leaves Atlassian.
3. Copy the **installation link**.
4. **Test it on a second site with an account that is not an app contributor.** Use another free dev site, or a teammate's.
   1. Install from the link.
   2. Do section 4.
   3. Load the sample building.
   4. Run the G-12 try-it.

   Judges see only the production version.

## 7. The video (about 90 min including recording)

- **Follow** `submission/video-script.md` (4:30). It must stay **under 5:00**.
- **Make the gauge and sticker:**
  1. Print `print/gauge.svg`.
  2. Get the portal link for G-07 from the Darar page (**Gauges** tab > QR link).
  3. Turn the link into a QR image with any free QR generator, or `npx qrcode -o g07.png "<the link>"`.
  4. Stick it on the printed sticker.
  5. If you can, film it fixed across a real wall crack. Otherwise say on screen that the gauge is printed.
- **Record:**
  - The screen with OBS or Xbox Game Bar (Win+G).
  - The phone with its own screen recorder.
  - One take for the "resident submits, the reply arrives" part, with a clock visible.
- **Show on screen once:** "Sample building. Readings are sample data; rainfall is real Open-Meteo data."
- **No copyrighted music.** That is a contest rule.
- **Upload to YouTube as Public.** Put the link in Devpost.

**Words never to use** (see JUDGES.md):
- where occupants can see them: safe, stable, all clear
- overclaims: predicts or prevents collapse, early warning system, real-time, sensor or IoT, AI reads the gauge, certified
- the field's house style: deterministic, gate, ledger, receipts
- filler: AI-powered, seamless

## 8. Devpost submission (about 30 min)

1. Go to https://codegeist2026.devpost.com, **Join hackathon** (if you haven't), then **Enter a submission**.
2. Copy the text from `submission/devpost.md`: name, tagline, story sections, and the technology explanation.
3. Fill in the fields:

   | Field | What to enter |
   |---|---|
   | Category | Apps for Specialized Industries |
   | Installation link | from section 6 |
   | Testing instructions | "See JUDGES.md in the repo", plus the link |
   | Video | the YouTube link |
   | Repo | https://github.com/Daryl-69/darar-jsm, or your fork if your code changes live there |
   | Built with | atlassian-forge, jira-service-management, jira, javascript, forge-ui-kit, open-meteo |
   | Images | 3-5 screenshots: Needs attention, the resident's reply on the portal, the engineer evidence panel, the danger form |

4. **Add every team member** (the original Darar author, GitHub Daryl-69, must be on the team).
5. **Submit by 12:30 AM IST.** Check the submission page shows as submitted.

## 9. Optional: the Marketplace bonus (only if everything above is done by 10 PM IST)

Only about 2 public entrants have a Marketplace listing, so the odds are good. But it needs a **second app copy**: a submitted app can't also be shared by link.

1. Copy the folder and `forge register` again with a new name. Then `forge deploy -e production`.
2. In the Developer console for that copy, go to **Distribution > Publish to Marketplace**. This needs a free Marketplace partner profile.
3. Fill in the listing:
   - name "Darar: crack monitoring for Jira Service Management"
   - free
   - screenshots
   - `PRIVACY.md` and `SUPPORT.md` links
4. Submit, then paste the **review ticket link** into the Devpost bonus field.
5. **If anything stalls for 30 minutes, drop it.**

## 10. Troubleshooting and getting help

| Problem | Fix |
|---|---|
| `forge` says Node is not supported | Install Node 24.22.1 or newer |
| `forge login` fails | Make a new API token and check the email |
| `forge lint` complains about a module property | Read the message. The JSM portal modules use `resource` + `render: native` + `resolver` (UI Kit 2). Remove any property it names as not allowed. |
| Changed scopes or egress after installing | `forge deploy`, then `forge install --upgrade --site ...` |
| No reply on a request | `forge logs -e development --since 15m` (or `-e production`) |
| Panel missing for a customer | The customer must be logged in to the portal, and the app must be installed on that site |
| Tests | `npm test`. The engine is in `src/engine/risk.js`; cases are in `test/*.test.js` |

**With Claude Code** (recommended):
1. Open the repo folder and run `claude`.
2. Say: *"Read docs/HANDOFF.md and JUDGES.md. I'm at step N. Help me finish the Codegeist submission."*
3. Paste any error text you see.

**Rules that matter:**
- Disclose on Devpost that the engine comes from our own Darar prototype (Techfest IIT Bombay x AWS, Nov 2026). The Forge app is new.
- Keep the "sample data" label.
- Credit "Weather data by Open-Meteo.com".

## 11. Final checklist

- [ ] `npm test`: 49 passing
- [ ] Deployed to production; installation link copied
- [ ] Link tested on a second site with a non-contributor account
- [ ] Load sample building works; the G-12 try-it opens a review; the decision reaches residents; danger opens an urgent review
- [ ] Video under 5:00, public on YouTube, no copyrighted music, sample-data label shown
- [ ] Devpost filled in: category Specialized Industries, installation link, video, repo, JUDGES.md, screenshots, team members
- [ ] Submitted before 12:30 AM IST (deadline 1:30 AM IST)
