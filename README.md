# Moving NYC — Subway Map Study

A web experiment that compares New York City's two official subway maps: the **geographic map** and the
**diagram** introduced in 2025. Participants find stations and plan routes on both maps while the site
times each step separately and records how they search.

| | |
|---|---|
| Participant link | `https://<your-site>/` — add `?src=friends` or `?src=mturk` |
| Sandbox (try-out, not counted) | `https://<your-site>/sandbox` |
| Results dashboard | `https://<your-site>/research` (password protected) |
| Study version | `moving-nyc-2026-12-v1` (stored with every session) |
| Maps | MTA subway map and subway diagram, April 2026 editions |

---

## 1. Research questions

1. **Finding.** Are stations found faster, and with fewer wrong clicks, on one map than the other?
2. **Planning.** Once both stations are found, are routes planned faster and more accurately on one map?
3. **Line hint.** Does telling people which trains stop at the start station help, and does it help more on one map?
4. **Who benefits.** Do these effects depend on familiarity with New York and its subway?

The first version of this experiment timed the whole task as one number, always showed the same map first, and
had a floor effect on accuracy. This version is designed around those three problems.

## 2. What a participant does (about 15–20 minutes)

1. **Consent** — what the study involves, what is recorded, and an agreement check box.
2. **About you** — nine questions (NYC residence and years, ride frequency, self-rated knowledge, usual planning tool, other transit systems, age band, colour vision, pointing device).
3. **Instructions and a three-question check** — must be answered correctly to continue; the number of attempts is recorded.
4. **Two blocks, one per map**, each with one practice route (with feedback) and four routes that count (no feedback).
5. **Final questions** — ease ratings per map, an attention check, preference, prior exposure to each map, usefulness of the hint, outside help, interruptions, two free-text boxes.
6. **Completion code** (used to approve Mechanical Turk work).

### One route = three separately timed steps

| Step | What happens | What ends it |
|---|---|---|
| Ready card | Untimed. The map is hidden. | Pressing **Start** |
| 1. Find the start | The start name and borough appear. | A click on the correct station name |
| 2. Find the destination | The destination name and borough appear. | A click on the correct station name |
| 3. Plan the route | The route builder appears, with the hint on hinted routes. | **Submit route** (or skip) |
| Confidence | Untimed. "How confident are you that this is the best route?" (1–5) | A click |

Click feedback is immediate and unmistakable: a correct click outlines the label in green, pins a
"START"/"DESTINATION" tag on it and shows a green banner; a wrong click outlines the clicked label in red,
names the station that was clicked, flashes the frame red and is counted; a click on empty map says so.
After 45 seconds a "show me" button appears; using it is recorded and the map flies to the station.

## 3. Design decisions and why

| Decision | Reason |
|---|---|
| **Three timed phases instead of one** | Finding a label and working out a route are different skills that the two maps may help differently. One total time cannot separate them. |
| **Each name appears only when its phase starts** | Nobody can search for the destination while "finding the start", and both find phases include the same short reading time. |
| **The borough is shown with each name** | Riders normally know roughly where they are going. Without it, find time is dominated by blind scanning of ~470 labels, which is noisy and says little about the map. |
| **Both maps for every participant (within-subject)** | People differ enormously in speed; comparing each person with themselves removes that from the comparison and needs far fewer participants. |
| **Map order counterbalanced** | Everyone gets faster with practice. Half start on each map so practice cannot favour one map. Order is assigned to keep the two orders equal among *completed* sessions. |
| **Blocked by map, with a practice route before each block** | Switching maps every trial would add switching cost to every measure. The practice route absorbs first-contact confusion with each map and the interface. |
| **12 pairs, 8 per participant** | More pairs than the first study (the explicit assignment) so results do not hinge on four routes, but a session short enough for unpaid friends and paid workers to finish carefully. |
| **Each pair is seen once per participant, on one map** | Seeing a pair twice would let memory, not the map, answer the second time. Across participants every pair appears on both maps. |
| **3 direct, 6 one-transfer, 3 two-transfer pairs; each block has 1 / 2 / 1** | Difficulty is balanced across maps *within* each participant. Direct routes give a baseline; two-transfer routes avoid a ceiling. |
| **Line hint varies per route (half of each block, balanced within difficulty)** | Makes the hint a within-subject factor crossed with map, so its effect and its interaction with map are both estimable. |
| **Hint shown only in the planning step** | The hint is about planning. Showing it earlier would also change how people search. |
| **Balanced assignment by minimisation** | New participants are steered to the emptiest pair × map × hint cells (finished sessions count fully, unfinished ones 35%). A fixed rotation breaks as soon as people drop out. Test sessions never count. |
| **Neutral names "Map A" and "Map B"** | "Old" and "new" invite a preference before anyone has used either. |
| **Accuracy = works and uses the fewest transfers** (primary); **stop-optimal** (secondary) | Under the strict rule one first-study route was 0/17 correct. A graded outcome keeps information: best / fewest transfers but extra stops / works with extra transfers / does not work / skipped. |
| **Routes are scored on the server against a frozen network** | The answer key never reaches the browser, so it cannot be read from the page source. The network is a fixed weekday-midday snapshot of the MTA schedule. |
| **No feedback on scored routes** | Feedback would teach the network and inflate later routes. |
| **Clock stops while the tab is hidden** | Reported times exclude time spent away; the away time is kept as its own column and long absences are flagged. |
| **Desktop or laptop only (≥ 1000 × 600 window, mouse or trackpad)** | The maps are unreadable on a phone and touch has no cursor to track. Window, screen and map-area sizes are recorded for every route. |
| **Completion code, hashed Worker ID** | Lets MTurk work be approved and blocks repeat participation without storing the Worker ID itself. |

### The station pairs

| Pair | From → To | Transfers | What it tests |
|---|---|---|---|
| Z1 | Canarsie–Rockaway Pkwy → Myrtle–Wyckoff Avs | 0 | Baseline: follow one line with no branches |
| Z2 | Grand Central–42 St → 14 St–Union Sq | 0 | Express versus local in the densest part of the map |
| Z3 | Forest Hills–71 Av → York St | 0 | One line through shared tracks across three boroughs |
| O1 | Pelham Bay Park → 161 St–Yankee Stadium | 1 | Two nearby stations with no direct link |
| O2 | Astoria–Ditmars Blvd → Mets–Willets Point | 1 | A simple cross-platform transfer |
| O3 | Bay Ridge–95 St → Coney Island–Stillwell Av | 1 | Choosing a transfer among lines that fan out together |
| O4 | Harlem–148 St → 116 St–Columbia University | 1 | Doubling back on a parallel line |
| O5 | Norwood–205 St → Middle Village–Metropolitan Av | 1 | A long route across four boroughs with two equally good transfer stations |
| O6 | Far Rockaway–Mott Av → Jamaica Center–Parsons/Archer | 1 | The edge of the system, where the two maps differ most in shape |
| T1 | Nassau Av → 68 St–Hunter College | 2 | A short trip that still needs two transfers |
| T2 | Morris Park → Bedford–Nostrand Avs | 2 | A long two-transfer route with one clearly best answer |
| T3 | Kosciuszko St → Junction Blvd | 2 | Linking two lines that never meet, through a third |

Selection rules: every endpoint name is unique in the system (a name such as "125 St" would need a line in
brackets, which leaks the hint); both maps print the name the same way; all five boroughs with subway service
are covered; no best route depends on an out-of-system walking transfer. Practice pairs (Inwood–207 St → Van
Cortlandt Park–242 St, Flatbush Av–Brooklyn College → Crown Hts–Utica Av) are never scored.
`lib/design.mjs` recomputes every pair's fewest-transfer count at start-up and refuses to run if one is wrong.

## 4. What is recorded

**Per route** (`Routes (CSV)`, one row per route, practice included and marked):

- Design: pair, map, map order, block, position, hint shown, transfers needed.
- Time: for each of the three phases, active ms, raw ms and hidden ms.
- Finding: wrong-station clicks, empty-area clicks, whether the station was shown on request.
- Route: outcome level, legal / fewest-transfer / best flags, transfers and stops versus the best, problem codes, the submitted and reference routes in words, confidence.
- Search behaviour per phase: cursor path length (in map widths), time to first movement and first click, number of view changes and zoom changes, highest zoom, share of the map the cursor visited (20 × 20 grid).
- Builder use: stations picked by click versus typing, train selections, transfers added and removed.
- Context: window and map-area size, pixel ratio, page loads, quality flags, timestamps.

**Per participant** (`Participants (CSV)`): source, status and last step reached, duration, completion code,
first map, quiz attempts, all questionnaire answers, free text, device details (screen, window, pixel ratio,
pointer type, platform, language, time-zone offset), quality flags.

**Per train taken** (`Route legs (CSV)`) and **per click** (`Clicks (CSV)`, with position, result and the
station hit). **Everything** (`raw JSON`) adds the full interaction log: cursor samples at up to 20 per second
in map coordinates, every zoom and pan, tab-hidden intervals and route-builder actions.

### Quality flags (reported, never applied automatically)

| Flag | Meaning |
|---|---|
| `attention_check_failed` | Did not choose "Disagree" on the instructed item |
| `used_outside_help` | Reported using something other than the on-screen map |
| `quiz_over_3_attempts` | Needed more than three tries at the instruction check |
| `touch_device`, `small_window` | Device outside the intended set-up |
| `away_over_30s` | Tab hidden for more than 30 s during a route |
| `plan_under_3s` | Route submitted in under 3 s |
| `reloaded` | The page was reloaded during the route (the route restarts) |
| `timing_mismatch` | Browser-reported time exceeds server-observed elapsed time |

## 5. Suggested analysis

- **Primary:** mixed-effects models with participant and pair as random effects. Log find time and log plan
  time ~ map × hint (plan only) + block + position; fewest-transfer accuracy with a logistic link.
- **Descriptive (on the dashboard):** each participant's Map B minus Map A difference with a 95% interval.
- **Moderators:** NYC residence, ride frequency, self-rated knowledge, prior exposure to each map.
- **Exclusions to decide before looking at results:** failed attention check, reported outside help,
  routes with the station shown on request (censored find time), routes flagged `away_over_30s`.
- With 8 routes per person, 36 completed sessions give 12 observations in every pair × map cell (6 per pair × map × hint cell) and 144 routes per map.

## 6. Running it on Mechanical Turk

1. Create a **Survey Link** project. Link: `https://<your-site>/?src=mturk`.
2. Ask for the completion code as the only answer field. Workers enter their Worker ID on the consent page.
3. Suggested settings: location US, approval rate ≥ 98%, ≥ 500 approved HITs, 45 minutes allotted, state
   "desktop or laptop only, about 15–20 minutes" in the title and description.
4. Pay at least the hourly rate your institution requires for 20 minutes of work; set `STUDY_PAYMENT` so the consent page states it.
5. Approve work by matching the code against the **Sessions** table on the dashboard. A worker who returns
   resumes their own session or is shown their existing code; they cannot take part twice.

For friends use `?src=friends`.

### Sandbox

`https://<your-site>/sandbox` runs the whole study as a try-out, for you or anyone you want to show it to. A banner
at the top marks it as a sandbox and has a **Start over** button, so it can be repeated as often as you like.

- Sandbox runs are stored with `source = test`. They never count towards the balancing of routes, maps and hints,
  they are hidden from the dashboard unless **Source** is set to "Sandbox runs only" or "Everything incl. sandbox",
  and they are left out of the downloads unless one of those two is selected.
- The sandbox keeps its own browser session, separate from a real one, so trying it does not disturb a real
  session in the same browser. (`?src=test` on the main link does the same thing as `/sandbox`.)
- Someone who has tried the sandbox has already seen the task and some of the routes. Do not also use them as a
  real participant.

## 7. Deployment

Hosted on Vercel as static files plus one serverless function. Settings (Project → Settings → Environment Variables):

| Variable | Required | Purpose |
|---|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `_TOKEN`) | yes | Results database. Added automatically when an Upstash Redis store is connected under **Storage**. |
| `ADMIN_PASSWORD` | yes | Dashboard password; also keys the Worker ID hash. Do not change it during data collection. |
| `STUDY_CONTACT` | recommended | Researcher name and email shown on the consent and final pages |
| `STUDY_IRB_NOTE` | if applicable | Protocol number or class-project statement shown on the consent page |
| `STUDY_PAYMENT` | for MTurk | Payment amount shown to workers |
| `STUDY_INSTITUTION` | no | Defaults to "New York University" |

Production, preview and local data are kept apart by key prefix, so preview deployments never mix with real data.

### Local use

```bash
npm start
```

opens the study at http://127.0.0.1:3000 with a local JSON file as the database (`.local-data/`, which also holds a generated dashboard password).

```bash
npm test
```

runs the scoring, design-balance, metrics and whole-session API tests. `node tools/e2e.mjs` drives a complete session in a real browser against a running server.

## 8. How the maps were made clickable

The two map PDFs are vector files, so station names can be read from them with their exact positions
(`tools/extract_stations.py`). Names with a unique match anchor a smooth fit from real-world coordinates to
the page; the remaining labels are matched outward along each service pattern. Same-name stations on parallel
lines (for example 96 St on the 1/2/3 and on the B/C) are then assigned jointly by checking which coloured
route in the PDF each label sits beside, and on the geographic map by the train letters printed under each
name. A few labels the PDFs store as outlines are placed by hand (`tools/manual-stations.json`).

- Of the 423 subway station complexes, 407 are clickable on the diagram and 419 on the geographic map.
- Every station a participant must find, and every station where a fewest-transfer route for any pair can
  change trains, is clickable on both maps (`node tools/check_transfers.mjs`; also enforced by the tests).
- `python3 tools/audit_labels.py` lists labels that sit closer to a route that does not serve them.
- Any station can also be typed into a transfer box, and whether a station was clicked or typed is recorded.

## 9. Known limits

- A click is matched to a station by its printed name, not its dot. The instructions say so, and empty-area clicks are counted separately from wrong-station clicks.
- A station typed into a transfer box is listed with its lines when several share a name, which tells the participant slightly more than the map does. Typed picks are counted per route so this can be checked.
- The network is a weekday-midday snapshot. Rush-hour-only and late-night patterns are not accepted.
- Zoom and window size are free, as they would be in real use; both are logged rather than fixed.
- Browser timing is accurate to a few milliseconds, which is far below the effects of interest.

## 10. Layout

```
api/study.mjs        the only server endpoint (/api/study?action=…)
lib/design.mjs       pairs, plan generation, balancing rule, questionnaires
lib/scoring.mjs      frozen network, best-route search, route grading
lib/metrics.mjs      interaction log → summary measures
lib/research.mjs     dashboard summary, cursor traces, CSV/JSON exports
lib/storage.mjs      Upstash Redis (REST) or local JSON file
lib/network.json     frozen MTA network; lib/map-stations.json  label positions
public/              participant pages (index, app, trial, viewer), dashboard (research.*), map images
tools/               map extraction, audits, end-to-end browser check
tests/               automated tests
```
