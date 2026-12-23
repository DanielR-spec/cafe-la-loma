# Café La Loma — brand direction and design system

## Product and journey map

The customer-facing app is a React/Vite storefront using React Router's hash router. Supabase supplies the published catalog, authentication, and orders. Checkout remains disabled until its payment integration is ready and verified.

| Route | User goal | Primary action |
| --- | --- | --- |
| `/` and `/product/:id` | Browse, filter, search, compare and choose coffee or brewing goods | View a product or add it to the cart |
| Cart drawer and `/checkout` | Review quantities, provide delivery details and pay | Continue to secure hosted checkout |
| `/account` | Sign in, create an account or recover access | Complete the selected account action |
| `/track` and `/track/:trackingCode` | Find an order and understand its status | Search by tracking code |

The app has no customer-facing admin route. This redesign keeps the existing routes and checkout/authentication behavior.

## Audit and content constraints

- The previous homepage relied on a generic stock-coffee hero and repetitive product cards, making the brand interchangeable with a typical storefront.
- The product reference image shows a dark pouch with a pressed mountain motif; the landscape images share a warm, high-altitude mood. Those references guide the illustration, palette, and visual rhythm. They are not inserted as product photography.
- The latest packaging mockups show Caturra, ground, in 250 g and 500 g concepts. The homepage labels these as mockups and does not present their price or availability as confirmed.
- The header and footer brand mark uses an illustrated mountain ridgeline adapted from the earlier packaging concept; it is not a verified geographic survey.
- Catalog images and descriptions continue to come from their existing source. Missing product photography remains explicitly identified rather than replaced with an unapproved image.
- The fallback catalog distinguishes raw coffee from planned roasted presentations. Its sample prices and availability caveats remain data, not new claims. Supabase stays the live catalog source when configured.
- Do not add unverified farm details, coordinates, awards, certifications, tasting notes, or inventory claims.

## Creative directions considered

### 1. La Loma topográfica — implemented

- **Concept:** A golden-hour mountain landscape paired with a matte-black coffee pouch and a fine-line mountain emblem.
- **Personality:** Grounded, tactile, observant, and quietly premium.
- **Palette:** Warm paper `#EEE9DF`, soft ivory `#F8F5EE`, charcoal `#252821`, forest `#29312A`, copper `#A14E34`, and sunrise gold `#E8B451`.
- **Typography:** Fraunces for expressive editorial headlines; DM Sans for clear product, navigation, and checkout information.
- **Layout:** Full-bleed landscape opening, numbered chapters, restrained rules, open product rows, and a warm-paper packaging note. No repetitive rounded-card template.
- **Imagery and products:** An original sunrise landscape and package mockups translate the supplied references without reusing watermarked landscape photos. The same `BrandMark` component appears in the header, footer, and pouch. Actual catalog images remain dynamic and unchanged; mockup sizes are clearly marked as unconfirmed.
- **Why it fits:** The gold-lit peaks and black pouch carry the reference imagery into the storefront, while the shared mountain mark makes the identity consistent and shopping details stay clear.

### 2. Tostión nocturna

- **Concept:** Treat the matte-black pouch as a night-sky object.
- **Personality:** Dramatic, intimate, and high-end.
- **Palette:** Near-black, deep forest, muted brass, and warm chalk.
- **Typography:** Restrained grotesk interface with compact editorial serif accents.
- **Layout:** Dark immersive product chapters, larger product imagery, and high-contrast purchase controls.
- **Imagery and products:** Requires approved low-light product photography; packages and variants take center stage.
- **Trade-off:** Distinctive, but a dark canvas across forms and checkout would be denser and require more contrast and mobile care.

### 3. Mercado de altura

- **Concept:** A bright, contemporary market journal for discovering coffee.
- **Personality:** Open, lively, and approachable.
- **Palette:** Sky, leaf green, warm white, and a sparing cobalt accent.
- **Typography:** Bold humanist sans-serif with straightforward numeric product labels.
- **Layout:** Landscape-led editorial chapters and open, scan-friendly product lists.
- **Imagery and products:** Sunlit, owner-approved landscape photography and clearly compared formats.
- **Trade-off:** Friendly and legible, but less connected to the dark embossed packaging reference.

## Design tokens

The storefront uses one light theme to keep coffee imagery, forms, and long checkout details readable. Color is reserved for brand emphasis and semantic status; typography and spacing establish most of the hierarchy.

| Role | Token | Value |
| --- | --- | --- |
| Page paper | `--bg-primary` | `#EEE9DF` |
| Secondary paper | `--bg-secondary` | `#E4DDCF` |
| Deep paper | `--bg-tertiary` | `#D8CEBD` |
| Raised surface | `--surface` / `--card-bg` | `#F8F5EE` |
| Primary text | `--text-primary` | `#252821` |
| Secondary text | `--text-secondary` | `#575A51` |
| Muted text | `--text-tertiary` | `#606259` |
| Brand copper | `--accent-color` | `#A14E34` |
| Hover copper | `--accent-hover` | `#793A29` |
| Forest panel | component token | `#29312A` |
| Harvest detail | component token | `#E0AB69` |
| Border | `--border-color` | `rgba(37, 40, 33, .16)` |
| Success / warning / error | `--success`, `--warning`, `--error` | `#3D6047`, `#946622`, `#963F32` |

Typography uses DM Sans for UI and body text and Fraunces for display headings. Shared spacing follows a 4 px base: 4, 8, 12, 16, 24, 32, 48, and 64 px (`--space-1` through `--space-8`). Corners stay nearly square for buttons and product rows, with 8–12 px reserved for utility surfaces.

## Components and interaction rules

- **Brand mark:** A reusable mountain-line SVG anchors the header and footer.
- **Navigation:** Desktop links remain visible; a labeled mobile disclosure preserves store, favorites, account, and order tracking.
- **Actions:** Charcoal primary actions, copper hover emphasis, and quiet underlined secondary actions. Tap targets remain at least 44 px.
- **Forms:** Consistent labeled inputs, visible keyboard focus, disabled state, and clear status/error feedback.
- **Catalog:** Dynamic product images and prices remain intact. Preview items use open, numbered editorial rows instead of generic white cards. Search, category filters, favorites, and product links remain available.
- **Product detail:** The existing dialog, variation selection, Escape handling, and add-to-cart behavior are preserved.
- **Cart:** The drawer remains a dialog with quantity controls, removal, totals, and the checkout path; empty and populated states use the new system.
- **Checkout:** Order summary, shipping form, payment-provider selection, payment return state, and secure hosted redirect remain unchanged functionally.
- **Account and tracking:** Existing Supabase authentication, recovery, order lookup, status labels, and tracking links are preserved.
- **Motion and focus:** Transitions remain brief; global `prefers-reduced-motion` support and visible focus styles are retained.

## Responsive behavior

- **Wide desktop:** Constrained 1360 px page width, asymmetric hero, two-column editorial catalog, and two-column checkout.
- **Tablet:** Hero and content reflow before navigation becomes crowded; forms and order details collapse to a single column at narrow widths.
- **Mobile:** All destinations remain available from the menu; the hero stacks artwork below its text, the catalog becomes a single column, and checkout/account/tracking controls remain full-width and touch-friendly.
- **Narrow phones:** Brand lockup simplifies to avoid horizontal scrolling; the page is checked down to a 320 px viewport.

## Before / after

| Before | After |
| --- | --- |
| Generic coffee-stock photo and text-over-image banner | Original golden-hour mountain illustration with a package-led editorial hero |
| Repeated rounded product cards and pill controls | Open numbered preview rows, clearer product hierarchy, and restrained rectangular actions |
| Header used a generic circular initials seal | Shared mountain-line brand mark and more legible cart action |
| Cart, checkout, account, and tracking used inconsistent card treatments | Shared paper/charcoal/copper system across the complete customer journey |
| Missing photos could fall back to a third-party placeholder | Missing catalog imagery is handled without an external placeholder |

## Validation and remaining work

The changes are UI-only: routes, catalog queries, cart data, Supabase auth/order access, checkout validation, and hosted payment integration were not replaced. The storefront was checked at desktop, tablet, 390 px, and 320 px widths, including the mobile menu and the account, checkout, and tracking routes. Automated validation is `npm run check` and `npm test`.

Catalog photography still needs owner-approved product images. The reference pouch illustration is art direction, not a substitute for a verified product image. Complete payment and email workflows still require configured provider credentials and end-to-end testing; a visual redesign does not certify those integrations.
