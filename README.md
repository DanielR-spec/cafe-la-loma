# Café La Loma

[![Deploy to GitHub Pages](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml/badge.svg)](https://github.com/DanielR-spec/cafe-la-loma/actions/workflows/deploy.yml)

**Café La Loma** is a React and Vite coffee shop marketplace for browsing a sample selection of Colombian coffee, brewing equipment, and accessories. It is hosted on GitHub Pages.

- **Live website:** <https://danielr-spec.github.io/cafe-la-loma/>
- **Repository:** <https://github.com/DanielR-spec/cafe-la-loma>

> The catalog currently contains sample products and prices. Online payments and live order tracking are not connected yet.

## Features

- Browse eight sample coffees and coffee-related products.
- Filter products by category or view the products marked as seasonal favorites.
- Open a product detail modal with its description and product information.
- Add products to a cart, change quantities, and remove items.
- Keep cart contents in the browser's `localStorage`, so the cart is available again in the same browser.
- Review the cart's product totals on the checkout page.
- Use the product and order-tracking routes provided by the app. Product details work with the local sample catalog; order tracking currently displays that a Café La Loma order system still needs to be connected.

There are no customer accounts, live inventory, order database, or active checkout flow in the current application.

## Technology Stack

- **React 19** builds the user interface from reusable components.
- **Vite 8** runs the local development server and creates the production build.
- **JavaScript and JSX** are used for application code.
- **React Router 7** handles navigation with `HashRouter` routes.
- **Mercado Pago React SDK** is listed as a dependency, but the current checkout does not initialize or use it to take payments.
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
| `npm run predeploy` | Runs `npm run build`; this is the pre-deploy script configured in `package.json`. |
| `npm run deploy` | Runs the legacy `gh-pages` deployment command. The current automatic deployment uses GitHub Actions instead. |

There is no test script configured in `package.json` at this time.

## Project Structure

```text
.
├── .github/workflows/deploy.yml  # Automatic GitHub Pages build and deployment
├── public/                       # Static public files, including the favicon
├── src/
│   ├── assets/                   # Image and template assets
│   ├── components/               # Header, footer, product cards, modal, and cart
│   ├── contexts/CartContext.jsx  # Shared cart state and localStorage persistence
│   ├── pages/                    # Catalog, checkout summary, and tracking screens
│   ├── App.jsx                   # App layout and route definitions
│   ├── index.css                 # Shared theme and global styles
│   └── main.jsx                  # React application entry point
├── index.html                    # HTML entry point and page metadata
├── package.json                  # Dependencies and npm scripts
├── package-lock.json             # Locked npm dependency versions
└── vite.config.js                # Vite configuration and GitHub Pages base path
```

## Deployment

The site is published at <https://danielr-spec.github.io/cafe-la-loma/>. Vite sets `base` to `/cafe-la-loma/`, which makes built asset URLs work under the repository's GitHub Pages project path.

The workflow in `.github/workflows/deploy.yml` runs automatically when code is pushed to `main`. It checks out the repository, sets up Node.js 22, runs `npm ci` and `npm run build`, uploads the generated `dist/` directory, and deploys it with the official GitHub Pages Actions. It can also be started manually from the repository's **Actions** tab.

To enable publishing, open **Repository Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The workflow defines the permissions needed to publish and uses the `github-pages` deployment environment. No repository secrets are required for this static build.

## Environment Variables

The current frontend does not read environment variables. No `.env` file is needed to install, run, or build this version of the site.

The repository's `.gitignore` excludes `.env`. Keep local configuration files and credentials out of commits. Values prefixed with `VITE_` are bundled into client-side JavaScript and can be seen by website visitors, so they must never contain private API keys or other secrets.

## Payments and Integrations

- **Mercado Pago:** `@mercadopago/sdk-react` remains listed in `package.json`, but the current checkout is an order summary and information message only. It does not initialize Mercado Pago, submit a payment, or create an order. A secure server-side payment integration is still needed before accepting payments.
- **Order tracking:** the app has tracking routes and a code search screen, but no connected order service or database. Entering a code does not retrieve a real order.
- **External assets:** Google Fonts provides the page fonts, and Unsplash provides the product and hero images.
- **Backend:** this repository currently contains no application server or database. Product data is defined locally in `src/pages/Home.jsx`.

Do not add private payment credentials to frontend code or to a `VITE_*` variable. A future payment integration should keep private credentials on a server.

## Contributing

1. Create a branch for your change:

   ```bash
   git switch -c feature/describe-your-change
   ```

2. Make and review your changes locally. Run `npm run lint` and `npm run build` before submitting.
3. Commit and push your branch, then open a pull request against `main`.
4. After the change is merged or pushed to `main`, GitHub Actions builds and deploys the site automatically.

Please keep changes focused and do not commit `.env`, credentials, or generated `dist/` files.
