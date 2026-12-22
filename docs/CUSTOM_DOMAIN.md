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
