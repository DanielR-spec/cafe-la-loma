import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { normalizeShippingDetails } from './checkout-validation.mjs';
import { buildMercadoPagoOrder, validateMercadoPagoOrderResponse } from './mercado-pago-orders.mjs';
import { createCheckoutRequestHash, isUuid } from './checkout-idempotency.mjs';
import { cancelUnpaidCheckouts } from './cancel-unpaid.mjs';
import { isCheckoutProviderEnabled } from './provider-policy.mjs';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CART_ITEMS = 20;
const MAX_QUANTITY = 20;

type CheckoutVariant = {
  id: string;
  product_id: string;
  name: string;
  price: string | number;
  currency: string;
  products: { name: string; is_published: boolean };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCheckoutVariant = (value: unknown): value is CheckoutVariant =>
  isRecord(value) && typeof value.id === 'string' &&
  typeof value.product_id === 'string' && typeof value.name === 'string' &&
  (typeof value.price === 'string' || typeof value.price === 'number') &&
  typeof value.currency === 'string' && isRecord(value.products) &&
  typeof value.products.name === 'string' && value.products.is_published === true;

const isStripeUrl = (value: unknown) => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.stripe.com';
  } catch {
    return false;
  }
};

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

const corsHeaders = (origin: string) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
});

const jsonResponse = (body: unknown, status: number, origin: string) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' }
});

Deno.serve(async request => {
  const origin = request.headers.get('Origin');

  if (!origin || !allowedOrigins.includes(origin)) {
    return new Response('Origin not allowed', { status: 403 });
  }

  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(origin) });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, origin);
  }

  if (Deno.env.get('CHECKOUT_ENABLED') !== 'true') {
    return jsonResponse({ error: 'Checkout is temporarily disabled.' }, 503, origin);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN');
  const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Checkout is not configured.' }, 503, origin);
  }

  const authorization = request.headers.get('Authorization');
  const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearerToken) return jsonResponse({ error: 'Authentication required.' }, 401, origin);

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(bearerToken);
  if (authError || !user) return jsonResponse({ error: 'Authentication required.' }, 401, origin);

  let payload;
  try {
    const body = await request.text();
    if (body.length > 10_000) return jsonResponse({ error: 'Cart is too large.' }, 413, origin);
    payload = JSON.parse(body);
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400, origin);
  }

  const { items, provider = 'mercado_pago', idempotencyKey } = payload ?? {};
  const shipping = normalizeShippingDetails(payload?.shipping);
  if (
    !Array.isArray(items) ||
    items.length < 1 ||
    items.length > MAX_CART_ITEMS ||
    !isUuid(idempotencyKey) ||
    !['mercado_pago', 'stripe'].includes(provider) ||
    !shipping
  ) {
    return jsonResponse({ error: 'Invalid cart, shipping details, or order id.' }, 400, origin);
  }
  if (!isCheckoutProviderEnabled(provider)) {
    return jsonResponse({ code: 'provider_disabled', error: 'This payment provider is disabled.' }, 503, origin);
  }
  const requestedItems: { variantId: string; quantity: number }[] = [];
  for (const item of items) {
    const variantId = item?.variantId ?? item?.variant_id;
    const quantity = item?.quantity;
    if (
      typeof variantId !== 'string' ||
      !UUID_PATTERN.test(variantId) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return jsonResponse({ error: 'Each cart item needs a valid variantId and quantity.' }, 400, origin);
    }
    requestedItems.push({ variantId, quantity });
  }

  if (new Set(requestedItems.map(item => item.variantId)).size !== requestedItems.length) {
    return jsonResponse({ error: 'Duplicate cart items are not allowed.' }, 400, origin);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const requestHash = await createCheckoutRequestHash({ provider, items: requestedItems, shipping });
  const resumeCheckout = (checkout: {
    order_id: string; tracking_code: string; total_amount: string | number;
    order_status: string; status: string; provider_reference: string | null;
    checkout_url: string | null; payment_status?: string;
  }) => {
    if (checkout.status === 'released_unclaimed') {
      return jsonResponse({
        code: 'checkout_released_unclaimed',
        error: 'The previous checkout was cancelled before payment dispatch.'
      }, 409, origin);
    }
    if (checkout.status === 'verified_terminal' &&
      ['approved', 'rejected', 'cancelled', 'refunded'].includes(checkout.payment_status ?? '')) {
      return jsonResponse({
        code: 'checkout_verified_terminal',
        paymentStatus: checkout.payment_status,
        error: 'The previous checkout has a verified final payment status.'
      }, 409, origin);
    }
    if (checkout.status !== 'ready' || checkout.order_status !== 'pending' || !checkout.checkout_url) {
      return jsonResponse({
        code: 'unresolved_checkout',
        error: 'This checkout is already being processed or needs reconciliation. Contact support before trying again.'
      }, 409, origin);
    }
    if (provider === 'mercado_pago') {
      try {
        validateMercadoPagoOrderResponse({
          id: checkout.provider_reference,
          external_reference: checkout.order_id,
          currency: 'COP',
          country_code: 'COL',
          total_amount: String(checkout.total_amount),
          checkout_url: checkout.checkout_url
        }, { external_reference: checkout.order_id, total_amount: String(checkout.total_amount) });
      } catch {
        return jsonResponse({ error: 'Saved provider checkout URL is invalid.' }, 500, origin);
      }
    } else if (!isStripeUrl(checkout.checkout_url)) {
      return jsonResponse({ error: 'Saved provider checkout URL is invalid.' }, 500, origin);
    }
    return jsonResponse({
      orderId: checkout.order_id,
      trackingCode: checkout.tracking_code,
      provider,
      ...(provider === 'stripe'
        ? { url: checkout.checkout_url }
        : { init_point: checkout.checkout_url })
    }, 200, origin);
  };
  const findExistingCheckout = async () => {
    const { data, error } = await admin.rpc('get_checkout_request', {
      p_user_id: user.id,
      p_request_key: idempotencyKey,
      p_request_hash: requestHash,
      p_provider: provider
    });
    if (error) {
      const conflict = error.message?.includes('Idempotency key reused');
      return jsonResponse({
        error: conflict ? 'This checkout key belongs to a different request.' : 'Unable to inspect checkout attempt.'
      }, conflict ? 409 : 500, origin);
    }
    return data ? resumeCheckout(data) : null;
  };
  const existingCheckout = await findExistingCheckout();
  if (existingCheckout) return existingCheckout;

  if (provider === 'mercado_pago' && !mpAccessToken) {
    return jsonResponse({ error: 'Mercado Pago is not configured.' }, 503, origin);
  }
  if (provider === 'stripe' && !stripeSecretKey) {
    return jsonResponse({ error: 'Stripe is not configured.' }, 503, origin);
  }

  const { data: variants, error: variantsError } = await admin
    .from('product_variants')
    .select('id, product_id, name, price, currency, products!inner(name, is_published)')
    .in('id', requestedItems.map(item => item.variantId))
    .eq('is_active', true)
    .eq('products.is_published', true);

  if (variantsError || !variants || variants.length !== requestedItems.length) {
    const concurrentCheckout = await findExistingCheckout();
    if (concurrentCheckout) return concurrentCheckout;
    return jsonResponse({ error: 'One or more cart items are unavailable.' }, 400, origin);
  }

  const checkedVariants: CheckoutVariant[] = [];
  for (const variant of variants) {
    if (!isCheckoutVariant(variant)) {
      return jsonResponse({ error: 'Catalog data is invalid.' }, 409, origin);
    }
    checkedVariants.push(variant);
  }
  const variantById = new Map(checkedVariants.map(variant => [variant.id, variant]));
  const orderItems = [];
  let totalAmount = 0;
  for (const requested of requestedItems) {
    const variant = variantById.get(requested.variantId);
    if (!variant || variant.currency !== 'COP') {
      return jsonResponse({ error: 'One or more cart items are unavailable.' }, 409, origin);
    }
    const unitPrice = Number(variant.price);
    if (!Number.isSafeInteger(unitPrice) || unitPrice < 0) {
      return jsonResponse({ error: 'Invalid catalog price.' }, 409, origin);
    }
    orderItems.push({
      product_id: variant.product_id,
      variant_id: variant.id,
      quantity: requested.quantity,
      unit_price: unitPrice
    });
    totalAmount += unitPrice * requested.quantity;
  }

  if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0) {
    return jsonResponse({ error: 'Cart total is invalid.' }, 400, origin);
  }

  const reserve = () => admin.rpc('begin_checkout_reservation', {
    p_user_id: user.id,
    p_request_key: idempotencyKey,
    p_request_hash: requestHash,
    p_provider: provider,
    p_total_amount: totalAmount,
    p_items: orderItems,
    p_shipping: shipping
  });
  let { data: checkoutRequest, error: reservationError } = await reserve();
  if (reservationError?.message?.includes('Unresolved checkout exists for account') &&
    provider === 'mercado_pago' &&
    await cancelUnpaidCheckouts({ admin, userId: user.id, accessToken: mpAccessToken })) {
    ({ data: checkoutRequest, error: reservationError } = await reserve());
  }
  if (reservationError || !checkoutRequest?.order_id || !checkoutRequest?.tracking_code) {
    const concurrentCheckout = await findExistingCheckout();
    if (concurrentCheckout) return concurrentCheckout;
    const insufficientStock = reservationError?.message?.includes('Insufficient available stock');
    const inventoryNotConfigured = reservationError?.message?.includes('Inventory pool mapping missing');
    const closedAttempt = reservationError?.message?.includes('Checkout attempt is closed');
    const unresolvedCheckout = reservationError?.message?.includes('Unresolved checkout exists for account');
    return jsonResponse({
      ...(unresolvedCheckout || closedAttempt ? { code: 'unresolved_checkout' } : {}),
      error: insufficientStock
        ? 'One or more cart items no longer have enough available stock.'
        : inventoryNotConfigured
          ? 'Checkout stock is not configured for one or more products.'
        : closedAttempt || unresolvedCheckout
          ? 'This checkout needs reconciliation. Contact support before trying again.'
        : 'Unable to reserve checkout stock safely.'
    }, insufficientStock || inventoryNotConfigured || closedAttempt || unresolvedCheckout ? 409 : 500, origin);
  }
  if (checkoutRequest.idempotent) return resumeCheckout(checkoutRequest);
  const savedOrderId = checkoutRequest.order_id;
  const savedOrder = { tracking_code: checkoutRequest.tracking_code };

  const siteUrl = new URL(origin);
  const basePath = (Deno.env.get('CHECKOUT_BASE_PATH') ?? '/').replace(/\/?$/, '/');
  const checkoutUrl = (status: string) => {
    const query = new URLSearchParams({ status, orderId: savedOrderId });
    return new URL(`${basePath}#/checkout?${query}`, siteUrl).toString();
  };

  if (provider === 'mercado_pago') {
    let orderRequest;
    try {
      orderRequest = buildMercadoPagoOrder({
        orderId: savedOrderId,
        email: shipping.email,
        items: checkedVariants.map(variant => {
          const requested = requestedItems.find(item => item.variantId === variant.id);
          if (!requested) throw new Error('Checkout variant is missing from cart');
          return {
            id: variant.id,
            title: `${variant.products.name} - ${variant.name}`,
            quantity: requested.quantity,
            unitPrice: Number(variant.price)
          };
        }),
        returnUrls: {
          success: checkoutUrl('success'),
          pending: checkoutUrl('pending'),
          failure: checkoutUrl('failure')
        }
      });
    } catch {
      return jsonResponse({ error: 'Unable to prepare a valid payment order.' }, 400, origin);
    }

    const { data: claimed, error: claimError } = await admin.rpc('claim_mercado_pago_dispatch', {
      p_user_id: user.id,
      p_request_key: idempotencyKey
    });
    if (claimError) return jsonResponse({ error: 'Unable to acquire checkout attempt.' }, 500, origin);
    if (!claimed) {
      return jsonResponse({
        error: 'This checkout is already being processed or needs reconciliation. Contact support before trying again.'
      }, 409, origin);
    }

    const markAmbiguous = async (reason: string) => {
      const { error } = await admin.rpc('mark_mercado_pago_dispatch_ambiguous', {
        p_user_id: user.id,
        p_request_key: idempotencyKey,
        p_reason: reason
      });
      if (error) console.error('Unable to flag ambiguous Mercado Pago checkout', error.code);
    };

    let providerResponse;
    try {
      providerResponse = await fetch('https://api.mercadopago.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(orderRequest),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      await markAmbiguous('provider_unreachable');
      return jsonResponse({ error: 'Payment outcome is unknown. Contact support before trying again.' }, 502, origin);
    }
    if (!providerResponse.ok) {
      const detail = await providerResponse.text().catch(() => '');
      console.error('Mercado Pago rejected the order', providerResponse.status,
        detail.replace(/[^\s"@]+@[^\s"@]+/g, '[email]').slice(0, 800));
      await markAmbiguous('provider_rejected');
      return jsonResponse({ error: 'Payment provider request needs reconciliation. Contact support before trying again.' }, 502, origin);
    }
    let providerOrder;
    try {
      providerOrder = await providerResponse.json();
    } catch {
      await markAmbiguous('invalid_provider_response');
      return jsonResponse({ error: 'Payment provider returned an invalid response.' }, 502, origin);
    }
    let createdOrder;
    try {
      createdOrder = validateMercadoPagoOrderResponse(providerOrder, orderRequest);
    } catch {
      await markAmbiguous('invalid_provider_response');
      return jsonResponse({ error: 'Payment provider returned an invalid order.' }, 502, origin);
    }

    const { error: completeError } = await admin.rpc('complete_checkout_attempt', {
      p_user_id: user.id,
      p_request_key: idempotencyKey,
      p_provider_reference: createdOrder.id,
      p_checkout_url: createdOrder.checkoutUrl
    });
    if (completeError) {
      await markAmbiguous('persistence_failed');
      return jsonResponse({ error: 'Unable to persist the Mercado Pago order safely.' }, 500, origin);
    }
    return jsonResponse({
      orderId: savedOrderId,
      trackingCode: savedOrder.tracking_code,
      provider: 'mercado_pago',
      init_point: createdOrder.checkoutUrl
    }, 200, origin);
  }

  const stripeParams = new URLSearchParams({
    mode: 'payment',
    success_url: checkoutUrl('success'),
    cancel_url: checkoutUrl('cancelled'),
    'metadata[order_id]': savedOrderId,
    'metadata[idempotency_key]': idempotencyKey,
    'client_reference_id': savedOrderId
  });
  if (user.email) stripeParams.set('customer_email', user.email);
  stripeParams.set('payment_intent_data[metadata][order_id]', savedOrderId);
  stripeParams.set('payment_intent_data[metadata][idempotency_key]', idempotencyKey);
  for (const [index, variant] of checkedVariants.entries()) {
    const requested = requestedItems.find(item => item.variantId === variant.id);
    if (!requested) return jsonResponse({ error: 'Cart and catalog do not match.' }, 409, origin);
    stripeParams.set(`line_items[${index}][quantity]`, String(requested.quantity));
    stripeParams.set(`line_items[${index}][price_data][currency]`, 'cop');
    stripeParams.set(`line_items[${index}][price_data][unit_amount]`, String(Math.round(Number(variant.price))));
    stripeParams.set(`line_items[${index}][price_data][product_data][name]`, `${variant.products.name} - ${variant.name}`);
  }

  let stripeResponse;
  try {
    stripeResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey
      },
      body: stripeParams,
      signal: AbortSignal.timeout(15_000)
    });
  } catch {
    return jsonResponse({ error: 'Payment provider could not be reached.' }, 502, origin);
  }
  if (!stripeResponse.ok) {
    return jsonResponse({ error: 'Payment provider could not create checkout.' }, 502, origin);
  }
  let session;
  try {
    session = await stripeResponse.json();
  } catch {
    return jsonResponse({ error: 'Payment provider returned an invalid response.' }, 502, origin);
  }
  if (typeof session.id !== 'string' || !isStripeUrl(session.url)) {
    return jsonResponse({ error: 'Payment provider returned an invalid checkout session.' }, 502, origin);
  }

  const { error: completeError } = await admin.rpc('complete_checkout_attempt', {
    p_user_id: user.id,
    p_request_key: idempotencyKey,
    p_provider_reference: session.id,
    p_checkout_url: session.url
  });
  if (completeError) {
    return jsonResponse({ error: 'Unable to persist the Stripe checkout session safely.' }, 500, origin);
  }
  return jsonResponse({
    orderId: savedOrderId,
    trackingCode: savedOrder.tracking_code,
    provider: 'stripe',
    url: session.url,
    sessionId: session.id
  }, 200, origin);
});
