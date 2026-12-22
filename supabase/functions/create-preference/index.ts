import { createClient } from 'npm:@supabase/supabase-js@2';
import { normalizeShippingDetails } from './checkout-validation.mjs';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CART_ITEMS = 20;
const MAX_QUANTITY = 20;

const isMercadoPagoUrl = value => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      (url.hostname === 'mercadopago.com' ||
        url.hostname.endsWith('.mercadopago.com') ||
        url.hostname === 'mercadopago.com.co' ||
        url.hostname.endsWith('.mercadopago.com.co'));
  } catch {
    return false;
  }
};

const isStripeUrl = value => {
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

const corsHeaders = origin => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
});

const jsonResponse = (body, status, origin) => new Response(JSON.stringify(body), {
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

  const { items, orderId, provider = 'mercado_pago' } = payload ?? {};
  const shipping = normalizeShippingDetails(payload?.shipping);
  if (
    !Array.isArray(items) ||
    items.length < 1 ||
    items.length > MAX_CART_ITEMS ||
    (orderId != null && (typeof orderId !== 'string' || !UUID_PATTERN.test(orderId))) ||
    !['mercado_pago', 'stripe'].includes(provider) ||
    !shipping
  ) {
    return jsonResponse({ error: 'Invalid cart, shipping details, or order id.' }, 400, origin);
  }
  if (provider === 'mercado_pago' && !mpAccessToken) {
    return jsonResponse({ error: 'Mercado Pago is not configured.' }, 503, origin);
  }
  if (provider === 'stripe' && !stripeSecretKey) {
    return jsonResponse({ error: 'Stripe is not configured.' }, 503, origin);
  }

  const requestedItems = [];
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
  const { data: variants, error: variantsError } = await admin
    .from('product_variants')
    .select('id, product_id, name, price, currency, products!inner(name, is_published), inventory(quantity)')
    .in('id', requestedItems.map(item => item.variantId))
    .eq('is_active', true)
    .eq('products.is_published', true);

  if (variantsError || !variants || variants.length !== requestedItems.length) {
    return jsonResponse({ error: 'One or more cart items are unavailable.' }, 400, origin);
  }

  const variantById = new Map(variants.map(variant => [variant.id, variant]));
  const orderItems = [];
  let totalAmount = 0;
  for (const requested of requestedItems) {
    const variant = variantById.get(requested.variantId);
    const inventory = Array.isArray(variant?.inventory) ? variant.inventory[0] : variant?.inventory;
    if (!variant || variant.currency !== 'COP' || !inventory || inventory.quantity < requested.quantity) {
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

  if (!Number.isSafeInteger(Math.round(totalAmount * 100))) {
    return jsonResponse({ error: 'Cart total is invalid.' }, 400, origin);
  }

  const { data: savedOrderId, error: orderError } = await admin.rpc('create_checkout_order', {
    p_order_id: orderId ?? null,
    p_user_id: user.id,
    p_total_amount: totalAmount,
    p_items: orderItems,
    p_shipping: shipping
  });
  if (orderError || !savedOrderId) {
    return jsonResponse({ error: 'Unable to create checkout order.' }, 500, origin);
  }
  const { data: savedOrder, error: savedOrderLookupError } = await admin
    .from('orders')
    .select('tracking_code')
    .eq('id', savedOrderId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (savedOrderLookupError || !savedOrder?.tracking_code) {
    return jsonResponse({ error: 'Unable to retrieve order tracking code.' }, 500, origin);
  }

  const siteUrl = new URL(origin);
  const basePath = (Deno.env.get('CHECKOUT_BASE_PATH') ?? '/').replace(/\/?$/, '/');
  const checkoutUrl = (status: string) => {
    const query = new URLSearchParams({ status, orderId: savedOrderId });
    return new URL(`${basePath}#/checkout?${query}`, siteUrl).toString();
  };
  const idempotencyKey = typeof payload?.idempotencyKey === 'string' && payload.idempotencyKey.length > 0
    ? payload.idempotencyKey.slice(0, 128)
    : crypto.randomUUID();

  if (provider === 'mercado_pago') {
    let preferenceResponse;
    try {
      preferenceResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          external_reference: savedOrderId,
          items: variants.map(variant => {
            const requested = requestedItems.find(item => item.variantId === variant.id);
            return {
              id: variant.id,
              title: `${variant.products.name} - ${variant.name}`,
              quantity: requested.quantity,
              currency_id: variant.currency,
              unit_price: Number(variant.price)
            };
          }),
          payer: user.email ? { email: user.email } : undefined,
          back_urls: {
            success: checkoutUrl('success'),
            pending: checkoutUrl('pending'),
            failure: checkoutUrl('failure')
          },
          auto_return: 'approved'
        }),
        signal: AbortSignal.timeout(15_000)
      });
    } catch {
      return jsonResponse({ error: 'Payment provider could not be reached.' }, 502, origin);
    }
    if (!preferenceResponse.ok) {
      return jsonResponse({ error: 'Payment provider could not create checkout.' }, 502, origin);
    }
    let preference;
    try {
      preference = await preferenceResponse.json();
    } catch {
      return jsonResponse({ error: 'Payment provider returned an invalid response.' }, 502, origin);
    }
    if (
      typeof preference.id !== 'string' ||
      !isMercadoPagoUrl(preference.init_point) ||
      (preference.sandbox_init_point != null && !isMercadoPagoUrl(preference.sandbox_init_point))
    ) {
      return jsonResponse({ error: 'Payment provider returned an invalid preference.' }, 502, origin);
    }

    const { error: updateOrderError } = await admin
      .from('orders')
      .update({ mp_preference_id: preference.id, updated_at: new Date().toISOString() })
      .eq('id', savedOrderId)
      .eq('user_id', user.id);
    const { error: paymentError } = await admin
      .from('payments')
      .upsert({
        order_id: savedOrderId,
        provider: 'mercado_pago',
        provider_reference: preference.id,
        status: 'pending',
        amount: totalAmount,
        currency: 'COP',
        idempotency_key: idempotencyKey,
        updated_at: new Date().toISOString()
      }, { onConflict: 'order_id,provider' });
    const { error: attemptError } = await admin
      .from('payment_attempts')
      .upsert({
        order_id: savedOrderId,
        provider: 'mercado_pago',
        provider_reference: preference.id,
        status: 'pending',
        amount: totalAmount,
        currency: 'COP',
        idempotency_key: idempotencyKey,
        metadata: {}
      }, { onConflict: 'order_id,provider,idempotency_key' });
    if (updateOrderError || paymentError || attemptError) {
      return jsonResponse({ error: 'Unable to save checkout preference.' }, 500, origin);
    }
    return jsonResponse({
      orderId: savedOrderId,
      trackingCode: savedOrder.tracking_code,
      provider: 'mercado_pago',
      init_point: preference.init_point,
      sandbox_init_point: preference.sandbox_init_point ?? null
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
  variants.forEach((variant, index) => {
    const requested = requestedItems.find(item => item.variantId === variant.id);
    stripeParams.set(`line_items[${index}][quantity]`, String(requested.quantity));
    stripeParams.set(`line_items[${index}][price_data][currency]`, 'cop');
    stripeParams.set(`line_items[${index}][price_data][unit_amount]`, String(Math.round(Number(variant.price))));
    stripeParams.set(`line_items[${index}][price_data][product_data][name]`, `${variant.products.name} - ${variant.name}`);
  });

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

  const { error: updateOrderError } = await admin
    .from('orders')
    .update({
      stripe_checkout_session_id: session.id,
      updated_at: new Date().toISOString()
    })
    .eq('id', savedOrderId)
    .eq('user_id', user.id);
  const { error: paymentError } = await admin
    .from('payments')
    .upsert({
      order_id: savedOrderId,
      provider: 'stripe',
      provider_reference: session.id,
      status: 'pending',
      amount: totalAmount,
      currency: 'COP',
      idempotency_key: idempotencyKey,
      updated_at: new Date().toISOString()
    }, { onConflict: 'order_id,provider' });
  const { error: attemptError } = await admin
    .from('payment_attempts')
    .upsert({
      order_id: savedOrderId,
      provider: 'stripe',
      provider_reference: session.id,
      status: 'pending',
      amount: totalAmount,
      currency: 'COP',
      idempotency_key: idempotencyKey,
      metadata: {}
    }, { onConflict: 'order_id,provider,idempotency_key' });
  if (updateOrderError || paymentError || attemptError) {
    return jsonResponse({ error: 'Unable to save checkout session.' }, 500, origin);
  }
  return jsonResponse({
    orderId: savedOrderId,
    trackingCode: savedOrder.tracking_code,
    provider: 'stripe',
    url: session.url,
    sessionId: session.id
  }, 200, origin);
});
