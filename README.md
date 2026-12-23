# Café La Loma

[![Deploy to GitHub Pages](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml/badge.svg)](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml)

**Café La Loma** is a React and Vite storefront for the farm's Caturra coffee, backed by Supabase and paid through Mercado Pago.

- **Live website:** <https://cafelaloma.co/>
- **Repository:** <https://github.com/DanielR-spec/cafe-la-loma>

> **Status:** the store is live and checkout is enabled. Orders reach Mercado Pago, but no real payment has yet been confirmed end to end. See [Before promoting the store](#before-promoting-the-store).

## What the store does

- **Catalog:** parchment and green coffee in 1, 5, and 10 kg; roasted whole-bean and ground coffee in 250 g and 500 g. Prices are in COP and shipping is free. Categories, search, product details, and a browser-persisted cart are included. An informational preview without prices or purchase buttons appears when the Supabase catalog is empty or unavailable.
- **Accounts:** registration, sign-in, and password recovery with Supabase Auth.
- **Favorites:** signed-in customers save products to their account (`favorites` table, row-level security per user).
- **Checkout:** the delivery form (name, email, address, phone with country code) is shown only after sign-in and is prefilled from the customer's latest order.
- **Payments:** a Supabase Edge Function creates a Mercado Pago Checkout Pro Order, and a scheduled job confirms it every 2 minutes. Browser redirects are never treated as payment confirmation.
- **Stock:** stock is reserved when checkout starts. All raw-coffee sizes of one type draw from the same pool; each roasted or ground size has its own. Starting a new checkout cancels the customer's earlier unpaid one.
- **Order tracking:** customers look up an order by its tracking code and see its progress: created, paid, in preparation, shipped, and delivered, with the carrier and tracking number when provided.
- **Order administration:** administrators move paid orders through those states at `/#/admin`.
- **Email:** account messages go through Resend (custom SMTP in Supabase Auth). The buyer gets a styled message with the tracking code and link when the order is paid, shipped, and delivered. The store gets a sale notice and is alerted when a payment cannot be confirmed.
- **WhatsApp agent:** an AI support agent that answers about products and orders and calls in a person by email. It is deployed but stays off until a number and keys are added; see [docs/WHATSAPP.md](docs/WHATSAPP.md).

Not included yet: catalog management in the site and catalog synchronization from Google Drive (the importer only validates and writes a local snapshot).

## Technology Stack

- **React 19** builds the user interface from reusable components.
- **Vite 8** runs the local development server and creates the production build.
- **JavaScript and JSX** are used for application code; Edge Functions use TypeScript on Deno.
- **React Router 7** handles navigation with `HashRouter` routes.
- **Supabase** provides authentication, PostgreSQL, row-level security, Edge Functions, and scheduled jobs.
- **Mercado Pago** Checkout Pro (Orders API) processes payments; the browser never receives the private access token.
- **ESLint 9** checks JavaScript and JSX code.
- **GitHub Actions and GitHub Pages** build and host the static website.

Fonts load from Google Fonts.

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

See [supabase/PAYMENTS.md](supabase/PAYMENTS.md) for the payment design and open items.

## Project Structure

```text
.
├── .github/workflows/deploy.yml  # Automatic GitHub Pages build and deployment
├── public/                       # Static files, including catalog images and the favicon
├── src/
│   ├── components/               # Header, footer, product cards, modal, favorites, and cart
│   ├── contexts/                 # Session, cart, and favorites state
│   ├── lib/                      # Supabase client and marketplace queries
│   ├── pages/                    # Catalog, account, checkout, tracking, and order admin screens
│   ├── App.jsx                   # App layout and route definitions
│   ├── index.css                 # Shared theme and global styles
│   └── main.jsx                  # React application entry point
├── supabase/
│   ├── migrations/               # Schema, row-level security, and checkout functions
│   ├── functions/                # Checkout, payment confirmation, and provider webhooks
│   ├── tests/                    # SQL, concurrency, and Edge Function tests
│   └── config.toml               # Which functions deploy and their gateway policy
├── scripts/                      # Drive catalog validation/import
├── docs/                         # Integration and operating guides
├── test/                         # Node.js unit tests
├── index.html                    # HTML entry point and page metadata
├── package.json                  # Dependencies and npm scripts
└── vite.config.js                # Vite configuration and custom-domain root path
```

## Deployment

The site is published at <https://cafelaloma.co/> using a GitHub Pages custom domain. Vite builds assets from `/`; `public/CNAME` preserves the domain during deployments. `public/404.html` redirects direct paths to the app's hash routes. The GitHub Pages project URL redirects to the custom domain.

The workflow in `.github/workflows/deploy.yml` runs automatically when code is pushed to `main`. It checks out the repository, sets up Node.js 22, runs `npm ci`, lint, and the production build, uploads `dist/`, and deploys it with GitHub Pages Actions. It can also be started manually from the repository's **Actions** tab.

The workflow reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from repository Actions variables. These public values are configured in the repository. The workflow deploys only the website; database migrations and Edge Functions are deployed separately to Supabase.

## Environment Variables

The storefront can run with the preview catalog without environment variables. To use Supabase locally, copy `.env.example` to `.env` and set the public project URL and publishable key:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
VITE_PAYMENT_PROVIDERS=mercado_pago
VITE_CHECKOUT_ENABLED=false
```

The repository's `.gitignore` excludes `.env`. Keep local configuration files and credentials out of commits. Values prefixed with `VITE_` are bundled into client-side JavaScript and can be seen by website visitors, so they must never contain private API keys or other secrets.

## Payments

- The pay button needs the Actions variable `VITE_CHECKOUT_ENABLED` (the workflow defaults it to `true`), and the server only accepts checkouts when the function secret `CHECKOUT_ENABLED=true`.
- **To stop sales**, set the function secret `CHECKOUT_ENABLED=false`. To also hide the button, set the Actions variable `VITE_CHECKOUT_ENABLED=false` and redeploy the site.
- `MP_ACCESS_TOKEN`, `RECONCILIATION_SECRET`, and `ALLOWED_ORIGINS` are Supabase Function secrets. The scheduled job reads its copy of the reconciliation key from Supabase Vault (`reconciliation_secret`); the two must match.
- `create-preference`, `reconcile-expired-checkouts`, `send-notifications`, `whatsapp-agent`, and the administrator-only `reconcile-manual-checkout` are deployed. Redeploy one with `npx supabase functions deploy <name> --project-ref <ref> --use-api`; [config.toml](./supabase/config.toml) holds the per-function policy.
- The `confirm-mercado-pago-payments` job polls Mercado Pago. No webhook is configured because the notification topic for this integration is not verified.
- The `send-order-emails` job runs `send-notifications` every 2 minutes. It needs the function secrets `RESEND_API_KEY` and `ALERT_EMAIL` and sends from `pedidos@cafelaloma.co`. Calling it with `{"test": true}` sends sample messages to `ALERT_EMAIL` only.
- Migrations `001`–`003` and `005` were applied manually, `004`, `006`, `007`, and `008` through the Supabase API, and `009` and `010` with `db query`. The CLI migration history is unreconciled: do not blindly run `db push`.
- Stripe is disabled in both the server and the interface. Keep it disabled until merchant eligibility is verified and its full payment lifecycle is integrated and tested.
- Mercado Pago does not let a seller pay themselves: the pay button stays disabled when signed in to the seller account. Test with a different person, card, and ID.
- How shared stock pools work: [MP_STOCK_POOL_SETUP.md](./supabase/MP_STOCK_POOL_SETUP.md). Do not duplicate balances between `inventory.quantity` and the pools.

## Running the store

- **Sales:** each paid order sends a notice to `ALERT_EMAIL`.
- **Fulfilment:** sign in with an administrator account (`profiles.role = 'admin'`) and open **Mi cuenta → Administrar pedidos**. Advance each order: in preparation → shipped (optionally with carrier and tracking number) → delivered. States only move forward; shipped and delivered email the buyer. The database records every change in `order_status_history`.
- **Refunds and chargebacks** made after approval are not tracked by the store. Review them in Mercado Pago.
- **Catalog and stock** are edited in Supabase (`products`, `product_variants`, `inventory_pools`).

## Before promoting the store

1. Complete one real purchase with someone other than the seller and confirm the order becomes `paid`.
2. Confirm that account emails and order emails arrive in an inbox, not in spam.
3. Add an external monitor: the built-in alerts cannot report a full Supabase or scheduler outage.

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
