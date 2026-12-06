# Name That Rock

`rocks.html` lets visitors suggest playful nicknames for striking rocks from archived rover photos and upvote their favourites. The nicknames are **unofficial**: the page says so, and notes that NASA's science teams name the rocks and targets they study themselves.

## Where the rocks come from

`scripts/mdlib/rocks.py` (called by `scripts/build_index.py`) writes `data/rocks/rocks.json`: up to 36 photos that Grok described (`description.source == "ai"`, quality `ok`) with a rock word in the tags or features (rock, layered rock, boulder, outcrop, slab). Photos of rover hardware are left out, and left/right camera twins count once. Order: Grok's `oddity_score` when the photo has one (highest first), then a small bonus for striking tags (layered, pitted, mottled, cracked), then newest first. Nothing is estimated or invented. Each card links to its image page and carries the NASA/JPL-Caltech credit.

**Weekly rotation.** Every Monday 00:00 UTC the page moves on by 3 rocks through that ranked list (`featuredIds` in `api/_lib/rocks.js`, copied in `assets/rocks.js`; `tests/api/rocks-client.test.js` keeps the two identical). New names can only be added to this week's rocks; upvotes work on any named rock, and the "Favourite names" list covers all weeks. If new photos change the pool, the featured trio can shift mid-week, but names stay attached to their photo.

## Backend (free)

- `GET /api/rocks` returns `{ok, writable, week, featured, rocks: {<imageId>: [{key, name, votes}]}}` (top 12 names per rock).
- `POST /api/rocks {action: "suggest", id, name}` adds a name with its first upvote (an existing name just gets an upvote). `POST /api/rocks {action: "upvote", id, key}` upvotes by key.
- Storage: one JSON blob, `rocks/names.json`, in the same private Vercel Blob store as the Detective votes. It needs `BLOB_READ_WRITE_TOKEN` (already set on the project). Writes use the blob's ETag with retries, so concurrent upvotes are not lost. Without the token `GET` still works (`writable: false`), `POST` answers `503`, and the page says naming is offline.

## Abuse controls

| Control | How |
|---|---|
| Length and characters | 2 to 30 characters; Latin letters, digits, spaces, `'` `-` `!` `?` only; at least two letters; at most four digits; no run of five identical characters. No dots or `@`, so no links or addresses. |
| Profanity and slurs | `api/_lib/rocks.js`: spellings are folded (accents, `5h1t`, `b!tch`, repeated letters, spaced-out letters), then checked against strong terms inside the text and against short ambiguous words only as whole words, so "Classic Rock" and "Grape" are fine. A refused name is never echoed back. |
| Rate limits | Per salted hash of the IP, in function memory only: 5 suggestions and 30 upvotes per 10 minutes. The salt is random per instance and never stored. |
| One upvote per name | The browser remembers what you upvoted (localStorage). The function also remembers, in memory for 24 hours, which IP hash backed which name, so a second try is refused. People behind one shared address (a school, a family router) share that limit. |
| Caps | 40 names per rock, 300 rocks in the store. |
| Personal data | None stored: no accounts, cookies, IPs or fingerprints. The blob holds only names and counts. |

## Moderation

`data/rocks/moderation.json` is the moderation path. Open `/api/rocks` and copy the `key` of the offending name, then add it to `hidden` (hide everywhere) or as `"<imageId>::<key>"` (hide on one rock), and deploy. Hidden names disappear from the listing at once and cannot be suggested again. They are also deleted from the stored blob the next time anyone writes to it (even a refused upvote, so you can force it with a POST `upvote` on the hidden key); after that the key can be taken off the list if you like. `blocked_terms` adds extra words (3+ letters, matched anywhere in the name) to the profanity filter, which also hides stored names that no longer pass. The API reads this file from the live site and caches it for a minute.

## Tests

`tests/test_rocks.py` (pool, wiring, deploy manifest) and `tests/api/rocks.test.js` / `rocks-client.test.js` (filter, limits, store, handler, rotation parity), all run by `python3 -m pytest`.

## Deploy

As for the Detective: deploy from a fresh clone with `scripts/vercel_manifest.py`; the manifest must include `api/*.js`, `api/_lib/*`, `package.json`, `plan/`, `science/` and `data/rocks/`. Check `/api/votes`, `/api/dataset` and `/api/rocks` return 200 afterwards.
