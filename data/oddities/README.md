# Mars oddities dataset

Grok's daily picks of the most unusual NASA rover raw images, from [Mars Diary](https://marsdiary.app/detective.html).

- `oddities.json`, `oddities.csv`: every image that has a Grok oddity score (0 = ordinary, 10 = very unusual) and a one-line reason.
  `grok_flagged` is true for scores of 6 or more. These files contain Grok's judgement only.
- `https://marsdiary.app/api/dataset?format=csv` (or `json`) is the same table plus the visitors' votes:
  `votes_interesting`, `votes_just_a_rock`, and one `tag_*` count per tag. It is generated live.
- Votes are anonymous counts per image. No account, cookie, IP address or free text is stored.

Licence: CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/). Attribution: "Mars Diary Oddities by David Adam Shirley (https://marsdiary.app/detective.html), CC BY 4.0. Scores and reasons were written by Grok. Images: NASA/JPL-Caltech raw images."

Scores are one model's opinion of a single JPEG, not a scientific finding. Raw images are unprocessed and
credited to NASA/JPL-Caltech; this project is not affiliated with NASA.
