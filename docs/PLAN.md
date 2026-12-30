# WeightApp plan

## Goals
- Log food in seconds by scanning, or by tapping foods eaten often.
- Track calories, protein, carbs, fat and cost.
- Track weight in lb against a weekly target, with height in feet and inches.
- Use fitness data without trusting inflated calorie figures.
- Get daily and weekly summaries from Claude.

Not planned: accounts, ads, streaks, social features, exercise logging.

## Architecture
| Piece | Job |
|---|---|
| Phone app (this repo, GitHub Pages) | Logs offline from a local database and syncs when connected |
| Private data repo | Permanent record: food, weight, prices, fitness data, summaries |
| GitHub jobs in the data repo | Import fitness data and send phone notifications |
| Claude scheduled cloud task | Reads the data repo each morning, runs the calculation script, writes the summary |

The phone holds a fine-grained GitHub token limited to the data repo's contents. All other secrets stay in the data repo's encrypted secrets.

## Food data
- Barcodes: Open Food Facts (15 product lookups and 10 searches a minute; never search as you type).
- Loose foods: CoFID 2021, trimmed and bundled (Open Government Licence v3.0).
- Every new food is checked against its label once, then the saved version is used.
- Log entries keep the calories, macros and price they were logged with, so later edits don't change history.

## Prices
No official UK supermarket API was found. Pack prices are typed in once and updated when they change. Cost = pack price / pack size x portion.

## Suggestions
Ranked by how often, how recently and at what time of day a food is eaten. Saved meals and "copy yesterday" are also available.

## Fitness data
- Source: Google Health API, read-only, imported daily by a GitHub job. Google Fit's API has been closed to new developers since May 2024.
- Sources: a watch, plus phone tracking at times when the watch isn't worn.
- Daily totals come from `dailyRollUp`, which uses local calendar days and merges overlapping records from different devices. The raw `list` method doesn't remove duplicates, so it is never used for totals.
- `dailyRollUp`: `steps`, `active-energy-burned`, `total-calories` (14 days per request at most) and `weight`. `reconcile`: `exercise`, which has no daily roll-up.
- Each day is fetched twice, for all sources (`all-sources`) and for the watch only (`google-wearables`). A large gap means the phone or another source supplied much of that day.
- The last few days are fetched again on each run, because devices can sync late.
- The OAuth app should be published rather than left in Testing, where refresh tokens expire after 7 days.
- To confirm during the build: steps and weight method support, and how gaps in watch wear are filled.

### Sense checks
Fitness calories never add to the food allowance. Instead:

1. Real calories burned are estimated from the user's own results: average daily intake minus (weight trend change in lb x 3,500 / days). It uses up to 28 days, skips the first week (mostly water loss), and needs 21 full days and 8 weigh-ins.
2. That is compared with Google's total over the same period, which gives a personal correction factor once there are about four weeks of well-logged data.
3. A script flags implausible days: missing data, mostly phone-tracked days, steps and calories that disagree, and sudden jumps. Google fills tracking gaps with an estimated resting burn, so days with little watch data count as low confidence and are left out of the correction factor.
4. Claude reviews the flags, explains them and says how far to trust the figure. It does not silently change data.

Under-logged food makes the first figure too low, so Google is not assumed to be wrong whenever the two disagree.

## Calorie target
Starts from height, weight, age, sex and activity, then adjusts using step 1 above. There is a minimum calorie level (1,500 for men, 1,200 for women): if the target pace would go below it, the app shows a slower, realistic pace.

## Dashboard
A Trends page in the same app, for phone or desktop. The page is public but empty; it loads data from the private repo only after a read-only token is entered on that device.

- Weight: daily readings, trend line, and pace against target
- Calories and macros against target
- Google's calories burned against the estimate from real results
- Spend by day, week and food
- Food history, searchable, with CSV export

## Summaries
- Daily, about 08:07 UK time: yesterday's numbers, weight trend, one suggestion.
- Weekly, on Mondays: progress review and any proposed target change, which the user approves in the app.
- Scripts do the maths; Claude interprets the results.
- If Claude's summary hasn't arrived by 10:23, a GitHub job writes a numbers-only one.
- Nothing is sent after three days without logging.

## Build order
All stages are built. Fitness import needs a Google Cloud project to be connected.

1. Scanner test, with automatic deployment
2. Food log, macros and sync to the data repo
3. Weight, trend and calorie target
4. Quick add: suggestions, saved meals, search and CoFID foods
5. Prices and spend
6. Trends dashboard
7. Fitness import and sense checks
8. Claude summaries and notifications
