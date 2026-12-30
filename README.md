# WeightApp

A small installable web app for tracking food, weight and food cost. UK foods, weight in lb, height in feet and inches.

The full plan is in [docs/PLAN.md](docs/PLAN.md). The app is currently at stage 1, the scanner test.

## Development

```
npm install
npm run dev
npm test
npm run build
```

Pushing to `main` runs the tests and publishes to GitHub Pages. The installed app updates itself.

This repo is public, so it must never contain personal data, tokens or keys. Those belong in the private data repo.

Food data comes from [Open Food Facts](https://world.openfoodfacts.org), available under the Open Database License.
