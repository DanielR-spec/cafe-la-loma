# Café La Loma

[![Deploy to GitHub Pages](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml/badge.svg)](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml)

**Café La Loma** is a React and Vite storefront for Colombian coffee, brewing equipment, and accessories. The repository is being extended from a static catalog into a Supabase-backed marketplace; the live commerce flow is not yet production-ready.

- **Live website:** <https://cafelaloma.co/>
- **Repository:** <https://github.com/DanielR-spec/cafe-la-loma>

> The marketplace storefront is deployed. The live catalog, checkout providers, and order workflows are not production-ready until the remaining Supabase setup and end-to-end checks are complete.

## Current capabilities and limitations

- The storefront shows an informational local preview of the farm's Caturra coffees and planned presentations when the Supabase catalog is empty or unavailable. The preview has no prices, inventory counts, or purchase buttons; it is replaced by published Supabase products when available.
- Product browsing includes categories, search, product detail modals, and a browser-persisted cart.
- Supabase Auth customer sign-in and registration screens are implemented. The Supabase project has the marketplace schema and row-level security policies.
- Account recovery and password-reset screens are implemented; the Supabase Auth Site URL and redirect allowlist must include the custom domain for reset links to work.
- The checkout Edge Function creates Mercado Pago preferences or Stripe Checkout sessions server-side and records a separate payment attempt for each provider/session. Provider redirects are never treated as payment confirmation.
- The payment webhooks verify provider signatures, retrieve payment objects independently, check amount/currency against the order, deduplicate events, and apply state guards before changing an order.
- Order tracking calls the Supabase tracking-code lookup function.
- There is no admin catalog-management interface yet. Products and inventory must be managed through Supabase until one is built.
- The Drive importer validates a Google Sheet and Drive image metadata into a local JSON snapshot. It does not import that snapshot into Supabase or publish private Drive assets.
- The Supabase database has the marketplace schema but no approved live catalog or inventory. Migrations `002_payment_provider_attempts.sql` and `003_checkout_shipping.sql` were applied manually in the production SQL Editor; their CLI migration-history state has not been reconciled. The matching Edge Functions have not been deployed, and provider credentials are not configured. Do not treat checkout or order tracking as production-ready until setup and end-to-end testing are complete.

## Technology Stack

- **React 19** builds the user interface from reusable components.
- **Vite 8** runs the local development server and creates the production build.
- **JavaScript and JSX** are used for application code.
- **React Router 7** handles navigation with `HashRouter` routes.
- **Mercado Pago** preference creation and payment webhook logic run in Supabase Edge Functions; the browser never receives the private access token.
- **Supabase** provides authentication, PostgreSQL, row-level security, and Edge Functions.
- **Google Drive/Sheets** is supported by a read-only catalog validation/import script, not a live synchronization service.
- **ESLint 9** checks JavaScript and JSX code.
- **GitHub Actions and GitHub Pages** build and host the static website.

The interface also loads fonts from Google Fonts and product/hero images from Unsplash. These assets require an internet connection to load from those services.

## Getting Started

You need Git, Node.js, and npm. The deployment workflow uses Node.js 22; using Node.js 22 locally helps keep development and deployment environments consistent.

```bash
git clone https://github.com/DanielR-spec/cafe-la-loma.git
cd cafe-la-loma
npm ci
npm run dev
```

Vite prints a local address in the terminal, usually `http://localhost:5173/`. Open that address in a browser. Changes to source files appear during development without a manual rebuild.

## Available Commands

Run these from the repository folder:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the local Vite development server. |
| `npm run build` | Builds the production site into `dist/`. |
| `npm run preview` | Serves the existing production build locally for a quick check. Run `npm run build` first. |
| `npm run lint` | Runs ESLint across the project. |
| `npm run check` | Runs lint and the production build together. |
| `npm test` | Runs the Node.js test suite. |
| `npm run sync:drive-catalog` | Validates and previews the Google Drive catalog (dry-run by default). |
| `npm run predeploy` | Runs `npm run build`; this is the pre-deploy script configured in `package.json`. |
| `npm run deploy` | Runs the legacy `gh-pages` deployment command. The current automatic deployment uses GitHub Actions instead. |

See [docs/DRIVE_SYNC.md](docs/DRIVE_SYNC.md) for the Google Sheets/Drive catalog sync setup, schema, and safe apply procedure.

See [docs/CATALOG_OPERATIONS.md](docs/CATALOG_OPERATIONS.md) for the database architecture, source-of-truth decisions, catalog field ownership, and administrator workflows.

See [docs/PRODUCTION_CHECKLIST.md](docs/PRODUCTION_CHECKLIST.md) for deployment, integration, and launch acceptance items.

## Project Structure

```text
.
├── .github/workflows/deploy.yml  # Automatic GitHub Pages build and deployment
├── public/                       # Static public files, including the favicon
├── src/
│   ├── assets/                   # Image and template assets
│   ├── components/               # Header, footer, product cards, modal, and cart
│   ├── contexts/CartContext.jsx  # Shared cart state and localStorage persistence
│   ├── contexts/AuthContext.jsx  # Supabase customer session
│   ├── lib/                      # Supabase client and marketplace queries
│   ├── pages/                    # Catalog, account, checkout, and tracking screens
│   ├── App.jsx                   # App layout and route definitions
│   ├── index.css                 # Shared theme and global styles
│   └── main.jsx                  # React application entry point
├── supabase/
│   ├── migrations/               # Marketplace schema and row-level security
│   └── functions/                # Checkout and payment-provider webhooks
├── scripts/                      # Drive catalog validation/import
├── docs/                         # Integration and operating guides
├── test/                         # Node.js unit tests
├── index.html                    # HTML entry point and page metadata
├── package.json                  # Dependencies and npm scripts
├── package-lock.json             # Locked npm dependency versions
└── vite.config.js                # Vite configuration and custom-domain root path
```

## Deployment

The site is published at <https://cafelaloma.co/> using a GitHub Pages custom domain. Vite builds assets from `/`; `public/CNAME` preserves the domain during deployments. `public/404.html` redirects direct paths to the app's hash routes. The GitHub Pages project URL redirects to the custom domain.

The workflow in `.github/workflows/deploy.yml` runs automatically when code is pushed to `main`. It checks out the repository, sets up Node.js 22, runs `npm ci`, lint, and the production build, uploads `dist/`, and deploys it with GitHub Pages Actions. It can also be started manually from the repository's **Actions** tab.

The workflow reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from repository Actions variables. These public values are configured in the repository. The storefront changes are deployed; the payment Edge Function changes still require separate Supabase deployment and verification.

## Environment Variables

The storefront can run with the sample catalog without environment variables. To use Supabase locally, copy `.env.example` to `.env` and set the public project URL and publishable key:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
VITE_CHECKOUT_ENABLED=false
```

The repository's `.gitignore` excludes `.env`. Keep local configuration files and credentials out of commits. Values prefixed with `VITE_` are bundled into client-side JavaScript and can be seen by website visitors, so they must never contain private API keys or other secrets.

## Payments and Integrations

- Migrations `002_payment_provider_attempts.sql` and `003_checkout_shipping.sql` have been applied manually to production; they add provider/attempt records and persist validated shipping details. The Supabase migration-history state has not been reconciled, so do not blindly re-run them with the CLI. Apply them normally to fresh environments. Shipping is currently free for all orders.
- Keep the GitHub Actions variable `VITE_CHECKOUT_ENABLED` unset or `false` until the migrations and matching checkout Edge Function are deployed and verified; set it to `true` only after test-mode checkout passes.
- The Supabase Edge Function secret `ALLOWED_ORIGINS` is configured for `https://cafelaloma.co`. `MP_ACCESS_TOKEN` and `MP_WEBHOOK_SECRET` are not configured; set them in Supabase Function secrets before deploying the Mercado Pago functions. Never put private credentials in `.env`, GitHub Actions variables, or any `VITE_*` variable.
- For Stripe, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in Supabase Function secrets. Set `VITE_PAYMENT_PROVIDERS=mercado_pago,stripe` only after the server credentials and a Stripe account are ready. A publishable key is not required by the hosted Checkout Sessions implementation.
- Deploy `create-preference`, `payment-webhook`, and `stripe-webhook` only after the relevant credentials and HTTPS webhook endpoints are configured. Register Mercado Pago webhook events and Stripe `checkout.session.completed`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, and `charge.refunded` with each provider.
- Set optional `CHECKOUT_BASE_PATH=/cafe-la-loma/` only if the legacy GitHub Pages project URL is used directly; the custom domain uses `/`.
- The current public code does not establish that Stripe onboarding is available for any Colombian legal structure. Keep Stripe disabled unless the owner verifies eligibility and activates the account.
- Supabase Auth now uses `https://cafelaloma.co/` as its Site URL and allows the exact redirect origin `https://cafelaloma.co`. Signup confirmation and password recovery email flows still need end-to-end testing on the custom domain.
- Product records, prices, variants, and inventory must be reviewed and entered before checkout can be exercised. The Drive importer currently produces a local snapshot only; it does not seed Supabase.
- Google Fonts and Unsplash remain external asset sources. Replace sample product content and image references with approved business catalog data before public commerce launch.

Never expose the service-role key, database password, Mercado Pago access token, or webhook secret in frontend code, GitHub variables, or chat. Use Supabase Function secrets for server-side credentials.

## Contributing

1. Create a branch for your change:

   ```bash
   git switch -c feature/describe-your-change
   ```

2. Make and review your changes locally. Run `npm run lint` and `npm run build` before submitting.
3. Commit and push your branch, then open a pull request against `main`.
4. After the change is merged or pushed to `main`, GitHub Actions builds and deploys the site automatically.

Please keep changes focused and do not commit `.env`, credentials, or generated `dist/` files.
