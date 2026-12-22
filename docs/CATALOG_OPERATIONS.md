# Catalog operations guide

## Where the catalog lives

- **Database provider:** Supabase PostgreSQL.
- **Configured project:** `lgmmtbwcioxwvuwkkkyv` (`https://lgmmtbwcioxwvuwkkkyv.supabase.co`).
- **Environment:** the repository's local `.env` is configured for this project. Migrations `001_marketplace.sql`, `002_payment_provider_attempts.sql`, and `003_checkout_shipping.sql` are applied remotely. Migrations 002 and 003 were applied manually in the production SQL Editor; CLI migration-history tracking was not present during verification and has not been reconciled. Do not blindly re-run them against production.
- **Customer access:** the React application reads the public, anonymous catalog with the Supabase anon key. An anon key is intentionally public; it must not be replaced with a service-role key.
- **Live catalog state:** a live read check currently returned zero categories, zero products, and zero variants. No inventory or catalog health result can be confirmed publicly because inventory is not readable by the anonymous role.

Supabase is the authority for the live marketplace once records are published. The local sample catalog in `src/pages/Home.jsx` is only a fallback and is not a database of record.

## Database tables

| Table | Purpose | Primary key | Important foreign keys |
| --- | --- | --- | --- |
| `public.categories` | Product categories | `id uuid` | None |
| `public.products` | Parent product record | `id uuid` | `category_id -> categories.id` |
| `public.product_variants` | Sellable variants/SKUs and prices | `id uuid` | `product_id -> products.id` |
| `public.inventory` | Stock quantity by variant | `id uuid` | `variant_id -> product_variants.id`, unique |
| `public.order_items` | Historical sold products and variants | `id uuid` | `order_id`, `product_id`, `variant_id` |
| `public.orders` | Order history | `id uuid` | `user_id -> profiles.id` |
| `public.profiles` | User/admin role | `id uuid` | `id -> auth.users.id` |

Other operational tables include `payments`, `payment_attempts`, and `payment_webhook_events`. The latter two, plus provider columns/constraints added to existing tables, were added by migration `002`, which has been applied to production.

Migration `003` adds recipient/contact/address fields to each order and a service-role-only checkout RPC. Checkout currently applies the approved free-shipping policy, records `shipping_amount=0`, and keeps these details private to the order owner and administrators; the public tracking lookup does not return the address or phone. The schema and RPC permissions were verified in production after applying the migration. The matching Edge Function deployment and end-to-end checkout test remain outstanding.

### Product fields

| Field | Storage | Notes |
| --- | --- | --- |
| Product name | `products.name` | Required; no database default |
| Description | `products.description` | Optional |
| Product slug | `products.slug` | Required and unique |
| Category | `products.category_id` | Optional in the migration; public UI falls back to "Cafe" |
| Product image | `products.image_url` | One text URL field; no image table or Storage bucket is defined |
| Published state | `products.is_published` | Only published products are public |
| SKU | `product_variants.sku` | Optional but unique where supplied |
| Variant name | `product_variants.name` | Defaults to `Default` |
| Price | `product_variants.price` | COP `numeric(12,2)`, non-negative |
| Currency | `product_variants.currency` | Three uppercase letters; application expects COP |
| Variant state | `product_variants.is_active` | Controls whether a variant is public |
| Inventory | `inventory.quantity` | Integer, non-negative, one record per variant |

There is no separate product image table or primary/secondary image relationship in the migrations. The application currently supports one `image_url` per product.

## Data flow

1. `src/lib/marketplace.js` requests published products from Supabase.
2. `src/pages/Home.jsx` maps product, category, variant, and price fields into the storefront model.
3. `src/components/ProductModal.jsx` displays one or more variants and adds the selected variant to the browser cart.
4. `src/lib/supabaseClient.js` reads only public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configuration.
5. The Supabase Edge Function verifies variant price and inventory during checkout.
6. Payment webhooks update order/payment records; they do not publish or update catalog records.

A change in Supabase is visible after a successful browser reload. No CDN rebuild or GitHub Pages redeployment is required for database-only catalog changes.

## Source of truth

| Information | Authoritative source |
| --- | --- |
| Product name, description, slug | Supabase `products` |
| Category | Supabase `categories` and `products.category_id` |
| Product published state | Supabase `products.is_published` |
| Variant name and SKU | Supabase `product_variants` |
| Price/currency | Supabase `product_variants` |
| Availability | Active variant plus inventory quantity |
| Inventory | Supabase `inventory.quantity` |
| Product image URL | Supabase `products.image_url` |
| Live marketplace catalog | Supabase, not the Google or local snapshot |

The Google Sheets/Drive importer is currently isolated. It generates `data/catalog.json`; it does not update Supabase, upload a public image, or publish marketplace changes.

## Google Drive and spreadsheet support

There is a read-only Google Sheets/Drive importer at `scripts/sync-drive-catalog.mjs`.

### Exact spreadsheet columns

Required:

- `Name`
- `Category`
- `Price Current`
- `Status`

Optional:

- `SKU`
- `Price Before`
- `Description`
- `Notes`
- `Weight`
- `Roast`
- `Image Filename`
- `Badge`

`Status` is exactly `ACTIVE` or `ARCHIVED`. Prices must be positive whole-number COP values. Duplicate normalized SKUs and duplicate derived product IDs stop the import. Unknown columns produce warnings.

The importer:

- Reads the configured sheet range and image metadata directly inside one Drive folder.
- Matches images by exact normalized filename stem, then SKU, then product name.
- Requires a unique image match for every active product.
- Archives removed or explicitly archived products in the JSON snapshot.
- Never writes back to Google Sheets or Drive.
- Never writes below `public/` or `dist/`.
- Blocks an empty active export unless `--allow-empty` is explicit.

In the current local environment, no Drive IDs or Google credentials are configured. No Spreadsheet or image folder account can therefore be named from the repository. See `docs/DRIVE_SYNC.md` for setup and commands.

## Product operations

The repository currently has no admin catalog interface. With RLS, an authenticated administrator can manage categories, products, variants, and inventory directly through Supabase or a future admin application.

For a live product:

1. Create the category if needed.
2. Insert the product with `is_published=false` for review.
3. Insert one or more variants and set `COP` prices.
4. Insert one inventory row per variant.
5. Set `image_url` to a public, approved image URL.
6. Verify the records in Supabase.
7. Set `is_published=true`.
8. Reload the marketplace and verify the product, variant, price, category, and availability.

Do not remove a product referenced by `order_items`. The database protects historical order items with `ON DELETE RESTRICT`. Prefer setting `is_published=false` or variant `is_active=false` instead of deleting.

## Catalog validation

The live/public catalog should be checked for:

- products with blank names or slugs;
- unpublished or active inconsistencies;
- variants missing for published products;
- variants with missing or duplicate SKUs;
- prices missing, negative, zero, or not in COP;
- published products missing an image URL;
- categories missing or inactive;
- inventory rows missing for variants;
- negative inventory or duplicate inventory records;
- published variants with no active inventory;
- deleted or inactive category references.

Current live result: `categories=0`, `products=0`, `product_variants=0`. Therefore the catalog is empty rather than populated and no database records are available for row-level health checks. Inventory requires an authenticated or service-role check and should not be inspected through the public anon key.

## Missing capabilities and recommendations

Priority:

1. Build an authenticated admin catalog page for list, search, create, edit, publish/deactivate, variants, and inventory.
2. Seed or connect the reviewed catalog into Supabase.
3. Add a safe preview and apply workflow for CSV/Excel imports, with transaction-safe create/update behavior.
4. Replace or supplement the one-field `image_url` model with Supabase Storage and, only if needed, a product-image table supporting primary/secondary images.
5. Join inventory with public catalog queries or explicitly expose only availability to avoid stale out-of-stock behavior.
6. Decide whether Google Drive is a file repository or an intended source of truth. It is neither currently connected nor synchronized to Supabase.
7. Add import/export templates, validation reports, and dry-run previews before production use.
