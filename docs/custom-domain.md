# Attaching a custom domain

Mars Diary uses **relative paths** everywhere, so it works at `https://davidadamshirley.github.io/mars-diary/` and at a domain root without code changes. Only the absolute URLs in `feed.xml`, `sitemap.xml` and the og/canonical tags come from `site.json`.

1. **Add a `CNAME` file** at the repo root containing just the domain (for example `mars.example.com`). Commit it to `main`. (Or set the domain in *Settings → Pages*, which creates the file.)
2. **DNS records**
   - Apex domain (`example.com`):
     - `A` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
     - `AAAA` → `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - `www` subdomain: `CNAME` → `davidadamshirley.github.io`
   - A project subdomain such as `mars.example.com`: `CNAME` → `davidadamshirley.github.io`
3. In *Settings → Pages*, wait for the DNS check, then tick **Enforce HTTPS**.
4. **Verify the domain** in your GitHub account settings (*Settings → Pages → Add a domain*) to prevent takeover.
5. **Update `site.json`**: set `"base_url": "https://your.domain/"` (keep the trailing slash), then run `python3 scripts/build_index.py` and commit. This rewrites `feed.xml`, `sitemap.xml` and the canonical/og tags.
6. Optionally add a `Sitemap:` line to a `robots.txt` pointing at the new `sitemap.xml`.

## Current setup: marsdiary.app

`CNAME` contains `marsdiary.app` and `site.json` uses `https://marsdiary.app/`. DNS records at the registrar:

| Type | Host | Value |
|---|---|---|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| AAAA | @ | 2606:50c0:8000::153 |
| AAAA | @ | 2606:50c0:8001::153 |
| AAAA | @ | 2606:50c0:8002::153 |
| AAAA | @ | 2606:50c0:8003::153 |
| CNAME | www | davidadamshirley.github.io. |

`.app` is on the HSTS preload list, so browsers only load it over HTTPS; the site works once GitHub has issued the certificate (usually within an hour of DNS resolving), then turn on **Enforce HTTPS**.
