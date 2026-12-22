# Café La Loma UI/UX audit and design system

## Product and journey map

The current app is a React 19/Vite storefront using React Router's hash router, Supabase for the live catalog, authentication and orders, and hosted payment providers. Its customer-facing routes are:

| Route | User goal | Primary action |
| --- | --- | --- |
| `/` and `/product/:id` | Browse, filter, search, compare and choose coffee or brewing goods | View a product or add it to the cart |
| Cart drawer and `/checkout` | Review quantities, provide delivery details and pay | Continue to secure hosted checkout |
| `/account` | Sign in, create an account or recover access | Complete the selected account action |
| `/track` and `/track/:trackingCode` | Find an order and understand its status | Search by tracking code |

No administrative route or admin role is exposed in the current frontend; the design pass stays focused on the live customer journey.

## Audit highlights

- On small screens the header previously hid every navigation link, including account and order tracking.
- The homepage already had a clear editorial coffee identity, but filter, input, button and status treatments were not consistently based on shared tokens.
- Product details were opened by clicking an image wrapper that was not keyboard-operable.
- The order-tracking status styles targeted mostly uppercase values while the app commonly receives lowercase order statuses.
- The cart used a heavy blurred overlay, a scaling hover effect and a blue-tinted checkout shadow that conflicted with its warm palette. Its empty-state illustration also had a click handler despite having no useful action.
- The mobile hero's origin note competed with the call to action; the product grid also kept a desktop-sized minimum card width.
- Catalog content currently distinguishes whole-bean and ground coffee and lists 250 g / 500 g options. Roast and grind details still say “por confirmar”; confirm these operational facts before removing those caveats or presenting raw/green coffee as a product.

## Three visual directions

1. **Origen contemporáneo — recommended.** Keep the existing warm, editorial character, refine it with quieter surfaces, clear espresso-colored actions and restrained terracotta accents. DM Sans remains practical for shopping details; Playfair Display supplies a subtle origin/story cue. This builds on the recognizable current storefront rather than imposing a new identity.
2. **Taller de tostión.** Use deeper cacao surfaces, copper accents and more immersive product photography. It could feel premium, but would make long product and checkout flows denser and require extra contrast care.
3. **Mercado limpio.** Use white surfaces, graphite text and a brighter botanical accent with a highly functional sans-serif system. It would scan well, but risks making an origin-led coffee brand feel generic.

## Tokens

The initial implementation is a light theme: the storefront is product- and content-focused, so a dark mode would add maintenance without improving its primary use case.

| Role | Token | Value |
| --- | --- | --- |
| Page background | `--bg-primary` | `#F7F3EC` |
| Soft surface | `--bg-secondary` | `#EEE7DC` |
| Raised surface | `--surface` / `--card-bg` | `#FFFDF9` |
| Primary text | `--text-primary` | `#30251F` |
| Secondary text | `--text-secondary` | `#766B60` |
| Muted text | `--text-tertiary` | `#796D62` |
| Primary action | `--accent-color` | `#82442D` |
| Hover action | `--accent-hover` | `#633522` |
| Border | `--border-color` | `rgba(65, 45, 31, .14)` |
| Success / warning / error | `--success`, `--warning`, `--error` | `#356B4C`, `#946019`, `#A34032` |

Typography uses DM Sans for interface and body copy and Playfair Display for editorial headings. The shared scale is 12, 14, 16, 20, 24 and 32 px (`--text-xs` through `--text-2xl`); display headings may use responsive `clamp()` values where needed.

Spacing is a 4 px base scale: 4, 8, 12, 16, 24, 32, 48 and 64 px (`--space-1` through `--space-8`). Shared radii are 8, 12 and 18 px, with a pill radius reserved for compact filters and primary actions.

## Reusable UI and interaction rules

- **Navigation:** persistent desktop links; a labeled, expandable mobile menu preserves all destinations. Current destinations receive a quiet surface state.
- **Actions:** espresso primary buttons; secondary actions remain quiet. Disabled controls are visibly disabled.
- **Inputs:** consistent surface, border, placeholder and focus treatment; minimum 44 px control height.
- **Catalog:** shared responsive product grid, product cards with real links to details, clear price hierarchy, and visible presentation/weight information.
- **Product details:** the existing modal retains variation selection and add-to-cart behavior; Escape closes it.
- **Cart:** a restrained drawer, clear quantity controls, Spanish accessible labels and a direct path to checkout.
- **Order states:** semantic status colors remain subdued and cover lowercase as well as legacy uppercase values.
- **Feedback:** existing loading, empty and error messages are retained; errors use alert semantics where appropriate. Focus indicators are visible, and global motion is reduced for `prefers-reduced-motion`.

## Responsive guidance

- **Wide desktop:** constrain reading content to the existing 1240 px page width; use multi-column product browsing and the two-column checkout layout.
- **Tablet / narrow desktop:** keep navigation available and allow checkout/order details to collapse when columns become tight.
- **Mobile:** expose all navigation from the menu, keep search and category controls reachable, use two product columns where cards remain legible (one below 370 px), stack checkout and tracking details, and prevent horizontal page scrolling.
- Keep tap targets at least 44 px when adding or revisiting interactive controls. Preserve keyboard access and visible focus at every size.

## Implemented pass and comparison

| Before | After |
| --- | --- |
| Mobile header hid store, favorites, account and order links | Added an accessible mobile menu while retaining desktop navigation |
| Product-image click depended on a non-semantic `div` | Product details open through a keyboard-operable link |
| Product grid could remain one desktop-width column on phones | Two-column mobile catalog with a single-column fallback on very narrow screens |
| Hero support note could overlap the mobile CTA | Repositioned the note below the CTA on mobile |
| Order-state styling missed common lowercase values | Added subdued semantic styles for current and legacy status values |
| Focus and form controls had no shared global treatment | Added shared input and focus states, disabled states and reduced-motion support |
| Cart hover and checkout styling used stronger effects/colors than the rest of the shop | Reduced backdrop, hover movement and shadow intensity; translated cart action labels |

## Priorities and remaining review

1. Confirm the final SKU, roast, grind, availability and raw/green-coffee assortment, then make those distinctions explicit in product data and product detail copy.
2. Keep validating the complete cart → shipping → hosted payment → return/tracking journey against configured Supabase and payment-provider credentials; the local UI pass does not perform a real payment.
3. Consider a full dialog focus trap/return-focus treatment for the cart and product modal in a dedicated accessibility pass.
4. Revisit the design if an authenticated operations/admin interface is added; none is present in the current route map.

This is an incremental storefront refinement, not a replacement of the app's business logic or payment integrations.
