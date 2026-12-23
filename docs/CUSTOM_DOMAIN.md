# Custom domain

The GitHub Pages site uses `https://cafelaloma.co/` as its canonical URL. Vite
builds assets from the site root, and `public/CNAME` is copied into the Pages
artifact to preserve the custom domain across deployments.

Namecheap should use BasicDNS with these GitHub Pages records:

| Type | Host | Value |
| --- | --- | --- |
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| CNAME | `www` | `danielr-spec.github.io` |

Remove the Namecheap parking CNAME for `www` and its apex URL redirect before
adding these records. Keep unrelated mail records intact. Configure
`cafelaloma.co` as the custom domain in the repository's GitHub Pages settings
and enable HTTPS after GitHub verifies the DNS records.

For production authentication and checkout, add `https://cafelaloma.co` to the
Supabase Auth redirect allowlist and the checkout function's `ALLOWED_ORIGINS`.
Retain the old GitHub Pages origin temporarily if it is still used.

## Search visibility

The homepage includes a canonical URL, descriptive metadata, and basic
organization and website structured data. Its initial HTML includes the same
introductory text shown by the app so crawlers can read it before JavaScript
renders. Keep those texts and the homepage title in sync when editing them.

In Google Search Console, verify ownership of `cafelaloma.co`, submit
`https://cafelaloma.co/sitemap.xml`, and request indexing for the homepage.
Monitor indexing and search performance there; submission does not guarantee
indexing or ranking.

The app currently uses hash routes. Search engines generally do not treat URL
fragments as separate pages, so the sitemap only lists the homepage. Indexable
product pages require crawlable, non-fragment URLs with reliable page content
and hosting support for direct requests; do not add hash routes to the sitemap.
