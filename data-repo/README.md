# weightapp-data

Private data for WeightApp. **Keep this repository private.**

- `data/`: food log, foods, weights, fitness and summaries
- `scripts/`: summary numbers, fitness import and notifications
- `SUMMARY.md`: what Claude does each morning

## Connect Google Health

You need Node and the GitHub CLI, and a personal Google account that uses the Google Health app.

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate), create a project called WeightApp.
2. [Enable the Google Health API](https://console.developers.google.com/apis/library/health.googleapis.com) for it.
3. On the [Audience page](https://console.developers.google.com/auth/audience), choose External, then publish the app. In Testing, access stops after 7 days.
4. On the [Data access page](https://console.developers.google.com/auth/scopes), add the two read-only scopes: `activity_and_fitness.readonly` and `health_metrics_and_measurements.readonly`.
5. On the [Credentials page](https://console.developers.google.com/apis/credentials), create an OAuth client ID. Choose Web application and add `http://localhost:8765/` as an authorised redirect URI. Download the JSON file.
6. In this folder, run `node scripts/google-auth.mjs path/to/the-file.json` and open the link it shows. Google will warn that the app isn't verified, because it's your own.
7. Delete the JSON file.

## Jobs

| Job | When (UK time) |
|---|---|
| Fitness import | 06:37 |
| Claude's summary (a scheduled task on claude.ai) | 08:07 |
| Numbers-only backup, if Claude's didn't arrive | 10:23 |
| Notification | When a summary is added |
