# Updating the future missions timeline

The page at `missions.html` is a static, client-side timeline. It reads all of its facts from [`data/missions.json`](../data/missions.json). There is no paid API and nothing is generated at request time.

Last checked against sources: **6 December 2026**. Keep the `as_of` field honest when you edit.

## What to change

1. Edit `data/missions.json`.
2. Set `as_of` and `as_of_label` to the date you re-checked the sources.
3. Reload `/missions.html` locally (`python3 -m http.server 8000`) and confirm the timeline, filters (including country flags) and source links still work.
4. Commit the JSON. The HTML, CSS and JS only need a commit if the page itself changed.

## Fields

Each mission needs:

- `name`, `short_name`, `subtitle`, `agencies[]`, `countries[]` (ISO-style ids that match the `countries` list)
- `type` and `status` (ids from the `types` and `statuses` lists)
- `launch` and `arrival` objects with a `label`, and `uncertain: true` when the date is a target, a range, or unofficial
- `goal` — one plain sentence
- `notes` — context, caveats, related spacecraft
- `sources` — one or two official or reputable links (`title`, `url`)
- `bar_start` / `bar_end` — ISO dates used only to place the bar on the chart (optional; omit for cancelled missions with no schedule)
- `window` — `2026`, `2028`, `2031`, or `null`

If you add a country, add it to the `countries` list and vendor its 4×3 SVG from [flag-icons](https://github.com/lipis/flag-icons) (MIT) into `assets/vendor/flag-icons/`, with the licence file kept beside the flags.

If you add a type or status, add it to those lists so the filters and colours stay in sync. Colours for types live in `assets/missions.css` (`--t-orbiter`, and so on).

## Rules

- Do not invent dates, landing sites, or funding decisions. If a date is unofficial or implied, set `uncertain` and explain why in `launch.note` or `arrival.note`.
- Prefer official agency pages, then reputable news (Reuters, SpaceNews, Xinhua, Science/AAAS).
- Launch windows every ~26 months are background only; keep their start and end dates labelled as approximate.
- When a mission is cancelled or delayed, leave it on the list with the new status rather than deleting it.
- The `excluded` list should mention serious proposals that were considered and left out, and why.

## After a data change

The site is static, so a push alone may not update https://marsdiary.app until a production deploy of Vercel project `prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`. See [grok-bot-routine.md](grok-bot-routine.md).
