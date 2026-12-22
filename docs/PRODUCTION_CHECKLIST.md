# Production readiness checklist

## Deployment and routing

- [x] Deploy the storefront through GitHub Actions.
- [x] Verify `/#/account`, `/#/checkout`, and `/#/track`.
- [x] Add a GitHub Pages fallback so `/account`, `/checkout`, and `/track` redirect into the hash router.
- [ ] Smoke-test desktop and mobile layouts after each release.
- [ ] Verify browser console and network errors on the live site.

## Supabase and authentication

- [ ] Set the Supabase Auth Site URL to `https://cafelaloma.co/`.
- [ ] Add the custom domain to the Auth redirect allowlist and test signup confirmation and password recovery emails.
- [x] Keep the service-role key and payment credentials server-side.
- [ ] Apply migrations `002_payment_provider_attempts.sql` and `003_checkout_shipping.sql`.
- [ ] Verify RLS with anonymous, customer, and admin accounts.
- [ ] Verify session persistence, expiry, sign-out, and protected checkout behavior with real test accounts.

## Catalog and inventory

- [ ] Import owner-approved categories, products, variants, COP prices, images, and opening inventory.
- [ ] Replace sample Unsplash images with approved product photography.
- [x] Exclude published products without an active variant from catalog queries.
- [ ] Expose only a safe in-stock/out-of-stock signal to public catalog views.
- [ ] Define and implement atomic inventory reservation, release, and restocking rules.
- [ ] Verify unavailable variants cannot be added or purchased.

## Checkout, shipping, and orders

- [x] Shipping policy selected: free for all orders.
- [x] Collect recipient, address, city, department, and phone in checkout; server-side validation and private order storage require migration 003.
- [ ] Apply migration 003 and deploy the matching checkout Edge Function.
- [ ] Keep `VITE_CHECKOUT_ENABLED` unset or `false` until test-mode checkout passes; enable it only afterward.
- [ ] Make order creation idempotent across retries and page reloads.
- [ ] Verify provider return states against the database/webhook; never trust a redirect as proof of payment.
- [ ] Confirm tracking code delivery to the customer and verify public tracking exposes no address or phone.
- [ ] Test pending, paid, processing, shipped, delivered, cancelled, and refunded states.
- [ ] Run a test-mode order through payment, webhook, tracking lookup, and cleanup without touching production orders.

## Payment providers

- [ ] Configure `ALLOWED_ORIGINS` for `https://cafelaloma.co`.
- [ ] Configure Mercado Pago test credentials and deploy `create-preference` and `payment-webhook`.
- [ ] Configure the Mercado Pago test webhook and verify signatures, amount, currency, retries, and duplicate events.
- [ ] Keep Stripe disabled unless merchant eligibility and account activation are verified.
- [ ] If enabled, configure Stripe secrets, deploy `stripe-webhook`, and test COP amounts and webhook retries.
- [ ] Do not process real payments until all test-mode acceptance checks pass.

## Operations and integrations

- [ ] Build the role-protected admin interface for products, inventory, and orders.
- [ ] Decide whether Google Drive remains a manual source or becomes an approved sync source.
- [ ] Decide whether to offer a WhatsApp support link or integrate WhatsApp Business Platform.
- [ ] Configure email notifications for account recovery, order confirmation, and status changes.
- [ ] Document refund handling, credential rotation, and provider outage procedures.
