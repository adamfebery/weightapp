# WeightApp

A small installable web app for tracking food, weight and food cost. UK foods, weight in lb, height in feet and inches.

- Scan or search for food, with the ones you eat most offered first
- Calories, protein, carbs, fat and cost for each day
- Weight trend, and a target that adjusts to real results
- Trends dashboard on phone or desktop
- Google Health import, checked against real results
- Daily and weekly summaries from Claude

The design is in [docs/PLAN.md](docs/PLAN.md).

## How it fits together

| Part | Where |
|---|---|
| The app | `src/`, published to GitHub Pages |
| Calculations shared by the app and the jobs | `src/core/` |
| Scripts and jobs for the private data repo | `data-repo/` |

This repo is public, so it must never contain personal data, tokens or keys. Those belong in the private data repo.

## Development

```
npm install
npm run dev
npm test
npm run test:data
npm run build
```

Pushing to `main` runs the tests and publishes the app, which then updates itself on the phone.

After changing `src/core/` or `data-repo/`, update the private repo with `npm run publish:data -- owner/weightapp-data`.

## Data sources

- Products: [Open Food Facts](https://world.openfoodfacts.org), under the Open Database License.
- Basic foods: McCance and Widdowson's Composition of Foods Integrated Dataset 2021, Public Health England, under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
