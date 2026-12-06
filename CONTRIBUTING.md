# Contributing to Mars Diary

Thanks for helping! Good first contributions: fixing a wrong description, improving the search synonyms, adding camera names, improving accessibility, or tidying docs.

## Setup
```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest                         # Python tests + site smoke test + JS/Python stemmer parity (needs node)
python3 -m http.server 8000    # open http://localhost:8000/
```
No build step: the site is static HTML/JS and the pipeline is plain Python 3.11+ (standard library only at runtime).

## Ground rules
- **No paid-API requirement.** The default path is the Grok Bot routine (`docs/grok-bot-routine.md`) using the owner's subscription. The xAI provider stays optional and off unless `XAI_API_KEY` is set.
- **Never fake model output.** Every description records provider, model and timestamp. Hand-written examples must be `provider: "sample"` and are labelled as such on the site.
- **Never commit secrets or images.** Images are hot-linked from NASA; keep binaries out of the repo.
- Keep search stemming in `assets/search.js` and `scripts/mdlib/searchlib.py` identical; both are checked against `tests/fixtures/stem_vectors.json`.
- Use relative paths in the site so it works under `/mars-diary/` and at a custom domain root.
- `pending/` and `results/` are git-ignored working folders. Add or update tests with your change. Run `python3 scripts/build_index.py` after changing data and commit the result.

## Reporting wrong descriptions
Use the "Wrong description" issue template, with the image page URL. Corrections are applied by removing the `description` from the sol file so it goes into a later Grok batch.

## Pull requests
Small, focused PRs please; describe what changed and how you checked it. By contributing you agree your work is released under the MIT licence.
