# Citizen Mars Detective

`detective.html` shows the photos Grok found most unusual each day. Visitors vote **Interesting** or **Just a rock** and can tag what they see. The page shows Grok's view and the crowd's side by side, and offers the data as a public dataset (CC BY 4.0).

## Where the data comes from

| What | Where | How it is made |
|---|---|---|
| Grok's score and one-line reason | `description.oddity_score`, `description.oddity_reason` in `data/sols/<rover>/<sol>.json` | Written by the daily Grok Bot routine, validated by `scripts/merge_results.py` (see [grok-bot-routine.md](grok-bot-routine.md)). No paid API, nothing estimated by a script. |
| Public dataset, Grok only | `data/oddities/oddities.json`, `oddities.csv`, `README.md` | `scripts/mdlib/oddities.py`, called by `scripts/build_index.py`. Only images with a real score are listed. |
| Daily picks | `picks` in `oddities.json` | The top 5 flagged (score 6 or more) images of the most recent scored day. |
| Crowd votes | Vercel Blob store `mars-diary-oddity-votes` (private), blob `oddity/votes.json` | Written only by `api/vote.js`. |
| Dataset with votes | `/api/dataset?format=csv` or `json` | `api/dataset.js` merges `oddities.json` with the vote counts, live. |

With no scored images yet, the page says so and lists nothing. Scores for images that Grok described earlier arrive through `score_only` items in the next daily batches (`grokbot.oddity_backfill_per_batch`).

## Voting backend (free)

- `POST /api/vote` `{id, vote: "interesting" | "rock", tags?: [up to 3 fixed tags]}`; `GET /api/votes` returns all counts.
- Storage: one JSON blob in a private Vercel Blob store on the Hobby project. Updates use the blob's ETag (`ifMatch`) and retry, so concurrent votes are not lost. The project needs `BLOB_READ_WRITE_TOKEN` (set by connecting the store to the project).
- Only ids of images that are in `oddities.json` can be voted on; tags come from a fixed list (`tags` in `oddities.json`), so there is no free text.
- No personal data: no accounts, cookies or fingerprints. Abuse protection is best effort: one vote per image per browser (localStorage) and an in-memory per-IP rate limit inside the function (the IP is never stored). A determined person can still stuff the ballot, so treat the counts as a casual crowd signal, not a measurement.
- If the Blob token is missing, the API answers `503` and the page falls back to local-only voting with a visible note.

## Run locally

```bash
python3 scripts/build_index.py     # rebuilds data/oddities/
python3 -m pytest
npm install && npx vercel dev      # only if you want to try the api/ functions locally
```
