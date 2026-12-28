# Kids Guardian on Cloudflare Workers

The daily cleaner and educational discovery from `main_guardian.py`, rewritten
as a Cloudflare Worker that runs once a day from a Cron Trigger (03:00 UTC,
06:00 in Riyadh). It fits the Workers Free plan.

## What it does

The same rules as `cleaner.py` and `educator.py` (copied in `src/rules.ts`):

1. Checks your playlists, liked videos and subscriptions, and flags anything
   that matches the keyword list (whole words, safe channels skipped).
2. Searches for educational videos and, if `YT_PLAYLIST_ID` is set, adds new
   ones to the child playlist, skipping videos already in it.

**Preview by default.** Nothing on YouTube changes unless both
`DRY_RUN=false` and `YOUTUBE_WRITE_APPROVAL=I_APPROVE` are set, exactly as in
`safety.py`. Each run writes a JSON report to the Worker's logs
(Workers & Pages → youtube-cleaner → Logs).

## Differences from the Python version

- **No disk.** Reports go to the Worker logs instead of JSON files. Duplicate
  adds are avoided by reading the child playlist instead of a history file.
- **Free plan limit of 50 subrequests per run.** Each day runs 6 of the 24
  search queries and 2 of the 4 trusted channels in turn, so every query runs
  once every 4 days. Very long lists are finished on the next run, and the
  report lists what was left in `incomplete`.
- One search costs 100 YouTube quota units, so a run uses well under the
  default 10,000 units a day.

## Secrets (Settings → Variables and Secrets, type Secret)

| Name | Where it comes from |
| --- | --- |
| `GOOGLE_CLIENT_ID` | `client_id` in your `credentials.json` |
| `GOOGLE_CLIENT_SECRET` | `client_secret` in your `credentials.json` |
| `GOOGLE_REFRESH_TOKEN` | `refresh_token` in your `token.json` |

Optional variables: `YT_PLAYLIST_ID` (the child playlist), and the two live
flags above, only after reviewing a preview report.

If you don't have a `token.json` with a `refresh_token`, run
`python auth_google.py` on your computer once, as before.

## Commands

```bash
cd cloudflare
npm install
npm test          # never contacts YouTube
npm run typecheck
npm run dev       # then open /__scheduled to run once locally
npm run deploy
```
