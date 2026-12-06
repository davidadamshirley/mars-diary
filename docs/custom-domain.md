# Custom domain

Mars Diary uses **relative paths** everywhere, so it works at `https://davidadamshirley.github.io/mars-diary/` and at a domain root without code changes. Only the absolute URLs in `feed.xml`, `sitemap.xml` and the og/canonical tags come from `site.json`.

## Current setup: marsdiary.app on Vercel

The live site is the Vercel Hobby project `mars-diary` (`prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`) at https://marsdiary.app (and https://mars-diary.vercel.app). `www.marsdiary.app` 308-redirects to the apex. `site.json` uses `https://marsdiary.app/`.

DNS records at the registrar (Namecheap; nameservers stay `dns1.registrar-servers.com` / `dns2.registrar-servers.com`). Leave MX and SPF alone.

| Type | Host | Value |
|---|---|---|
| A | @ | 216.198.79.1 |
| A | @ | 64.29.17.1 |
| CNAME | www | 97137ba4495d4417.vercel-dns-017.com. |

(Vercel also accepts the older fallback A `@` → `76.76.21.21` and CNAME `www` → `cname.vercel-dns.com`.)

`.app` is on the HSTS preload list, so browsers only load it over HTTPS. Vercel issues the certificate (apex and www).

Git auto-deploy is not linked. After `scripts/daily_batch.sh merge` (or any other change that should go live), create a production deployment with the Vercel connector (`create_deployment`) for project `prj_QZQXCebnaxxiA0PcBOmWBSfmikIZ`. Never print tokens.

https://davidadamshirley.github.io/mars-diary/ is still served from GitHub Pages (`main`, site root). It does not use a custom domain; there is no `CNAME` file in the repo.

## If you host a copy on GitHub Pages only

1. **Add a `CNAME` file** at the repo root containing just the domain (for example `mars.example.com`). Commit it to `main`. (Or set the domain in *Settings → Pages*, which creates the file.)
2. **DNS records**
   - Apex domain (`example.com`):
     - `A` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
     - `AAAA` → `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - `www` subdomain: `CNAME` → `<user>.github.io`
   - A project subdomain such as `mars.example.com`: `CNAME` → `<user>.github.io`
3. In *Settings → Pages*, wait for the DNS check, then tick **Enforce HTTPS**.
4. **Verify the domain** in your GitHub account settings (*Settings → Pages → Add a domain*) to prevent takeover.
5. **Update `site.json`**: set `"base_url": "https://your.domain/"` (keep the trailing slash), then run `python3 scripts/build_index.py` and commit. This rewrites `feed.xml`, `sitemap.xml` and the canonical/og tags.
6. Optionally add a `Sitemap:` line to a `robots.txt` pointing at the new `sitemap.xml`.
