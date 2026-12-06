# Design system and shared UI

All shared tokens and components live in `assets/style.css` (top of file). Page CSS files use the tokens and only add layout.

- **Tokens** (`:root`): colour (`--bg --surface --surface-2 --line --text --muted --focus`), one colour per site category
  (`--cat-diary --cat-explore --cat-missions --cat-community --cat-listen --cat-plan --cat-science --cat-about`, used by the homepage
  badges and nav group labels), rover colours, data-kind colours, type scale (`--fs-*`), spacing (`--sp-*`), radii (`--r-*`),
  shadows, motion (`--ease --dur-*`), `--tap: 44px`, `--header-h`, `--page-top`. Muted text and every category colour pass AA on
  black (`tests/test_polish.py` checks this).
- **Components**: `.page-head` (eyebrow + h1 + lede), `.card-ui`, `.btn` / `.btn.primary` / `.btn.ghost` (>=44px), `.pill` with
  `.pill-perseverance|curiosity|measured|computed|modelled|archive|grok|sample` (science `.tag` and diary `.tag` and provenance `.badge`
  share it), `.skeleton`, `.state-box` (`.error`), `.site-footer`, `.gate-poster`.
- **Nav and footer**: `scripts/sync_nav.py` is the single source (`NAV` = plain links and dropdown groups; `FOOTER_LINKS`). It writes the
  header nav, the homepage badge row (derived from `NAV`: a child with a badge label gets a badge) and the footer into every page,
  including generated diary pages (`scripts/build_diary.py` calls it). Run `python3 scripts/sync_nav.py` after changing it.
  `assets/nav.js` handles the hamburger (<=1200px) and the dropdowns (click, Enter/Space, arrows, Escape, outside click).
- **Motion and states** (`assets/ui.js`, loaded after the footer on every page except the Live window): `MDUI.reveal`, `MDUI.skeleton`,
  `MDUI.empty`, `MDUI.error(host, text, retryFn)`, `MDUI.retry`. All animation is off under `prefers-reduced-motion` (one global rule
  plus per-component rules).
- **WebGL gate** (`assets/gate.js`): `globe.html` and `rovers.html` show a static poster and a "Load 3D" button on screens <=768px, with
  data-saver, `deviceMemory <= 4`, `hardwareConcurrency <= 4`, or without WebGL; otherwise the 3D scripts start automatically.
  `?load3d=1` skips the gate.
