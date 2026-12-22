# Café La Loma

[![Deploy to GitHub Pages](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml/badge.svg)](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml)

**Café La Loma** is a React and Vite storefront for Colombian coffee, brewing equipment, and accessories. The repository is being extended from a static catalog into a Supabase-backed marketplace; the live commerce flow is not yet production-ready.

- **Live website:** <https://danielr-spec.github.io/cafe-la-loma/>
- **Repository:** <https://github.com/DanielR-spec/cafe-la-loma>

> The live site still serves the previously deployed static version until the uncommitted marketplace changes are published.

## Current capabilities and limitations

- The storefront can display its local sample catalog or replace it with published products from Supabase. If the remote catalog is empty or unavailable, the local selection remains visible.
- Product browsing includes categories, search, product detail modals, and a browser-persisted cart.
- Supabase Auth customer sign-in and registration screens are implemented. The Supabase project has the marketplace schema and row-level security policies.
- The checkout Edge Function creates a Mercado Pago preference server-side. The payment webhook verifies provider signatures, checks payment amount/currency against the order, and stores no provider payload in customer-readable payment metadata.
- Order tracking calls the Supabase tracking-code lookup function.
- There is no admin catalog-management interface yet. Products and inventory must be managed through Supabase until one is built.
- The Drive importer validates a Google Sheet and Drive image metadata into a local JSON snapshot. It does not import that snapshot into Supabase or publish private Drive assets.
- The Supabase database currently has schema but no approved live catalog or inventory. Edge Functions have not been deployed, and Mercado Pago credentials are not configured. Do not treat checkout or order tracking as production-ready until setup and end-to-end testing are complete.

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
│   └── functions/                # Checkout and Mercado Pago webhook
├── scripts/                      # Drive catalog validation/import
├── docs/                         # Integration and operating guides
├── test/                         # Node.js unit tests
├── index.html                    # HTML entry point and page metadata
├── package.json                  # Dependencies and npm scripts
├── package-lock.json             # Locked npm dependency versions
└── vite.config.js                # Vite configuration and GitHub Pages base path
```

## Deployment

The site is published at <https://danielr-spec.github.io/cafe-la-loma/>. Vite sets `base` to `/cafe-la-loma/`, which makes built asset URLs work under the repository's GitHub Pages project path.

The workflow in `.github/workflows/deploy.yml` runs automatically when code is pushed to `main`. It checks out the repository, sets up Node.js 22, runs `npm ci`, lint, and the production build, uploads `dist/`, and deploys it with GitHub Pages Actions. It can also be started manually from the repository's **Actions** tab.

The workflow reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from repository Actions variables. These public values are configured in the repository. The marketplace changes in the current worktree still need to be published before the live site uses them.

## Environment Variables

The storefront can run with the sample catalog without environment variables. To use Supabase locally, copy `.env.example` to `.env` and set the public project URL and publishable key:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

The repository's `.gitignore` excludes `.env`. Keep local configuration files and credentials out of commits. Values prefixed with `VITE_` are bundled into client-side JavaScript and can be seen by website visitors, so they must never contain private API keys or other secrets.

## Payments and Integrations

- Configure `ALLOWED_ORIGINS` for the checkout Edge Function to include `https://danielr-spec.github.io`; set `MP_ACCESS_TOKEN` for checkout and both `MP_ACCESS_TOKEN` and `MP_WEBHOOK_SECRET` for the payment webhook using Supabase Function secrets. Never put these values in `.env`, GitHub Actions variables, or any `VITE_*` variable.
- Deploy `create-preference` and `payment-webhook` only after Mercado Pago credentials and the webhook URL are configured. The functions rely on the Supabase Edge Function runtime's `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` variables.
- The Supabase Auth Site URL is configured to the GitHub Pages storefront. Add other callback URLs only when the corresponding domain is controlled and needed.
- Product records, prices, variants, and inventory must be reviewed and entered before checkout can be exercised. The Drive importer currently produces a local snapshot only; it does not seed Supabase.
- Google Fonts and Unsplash remain external asset sources. Replace sample product content and image references with approved business catalog data before public commerce launch.

Never expose the service-role key, database password, Mercado Pago access token, or webhook secret in frontend code, GitHub variables, or chat. Use Supabase Function secrets for server-side credentials.

## Social Media and Marketing

- [Brand strategy](docs/social-media-brand-strategy.md)
- [30-day content calendar](docs/social-media-content-calendar.csv)
- [Implementation report](docs/social-media-implementation-report.md)
- [Reusable social assets](docs/social-assets/)

## Contributing

1. Create a branch for your change:

   ```bash
   git switch -c feature/describe-your-change
   ```

2. Make and review your changes locally. Run `npm run lint` and `npm run build` before submitting.
3. Commit and push your branch, then open a pull request against `main`.
4. After the change is merged or pushed to `main`, GitHub Actions builds and deploys the site automatically.

Please keep changes focused and do not commit `.env`, credentials, or generated `dist/` files.
