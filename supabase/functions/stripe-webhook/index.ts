import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  getVerifiedOrderStatus,
  getVerifiedPaymentStatus
} from '../payment-webhook/payment-validation.mjs';

const textEncoder = new TextEncoder();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const timingSafeEqualHex = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
};

const signPayload = async (secret: string, payload: string) => {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payload));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
};

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!webhookSecret || !stripeSecretKey || !supabaseUrl || !serviceRoleKey) {
    return new Response('Webhook is not configured', { status: 503 });
  }

  const signatureHeader = request.headers.get('stripe-signature');
  if (!signatureHeader) return new Response('Missing signature', { status: 401 });
  const rawBody = await request.text();
  const parts = Object.fromEntries(
    signatureHeader.split(',').map(part => part.trim().split('=', 2))
      .filter(part => part.length === 2)
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isSafeInteger(timestamp) || !/^[a-f\d]{64}$/i.test(signature ?? '')) {
    return new Response('Invalid signature', { status: 401 });
  }
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > 300) return new Response('Expired signature', { status: 401 });
  const expected = await signPayload(webhookSecret, `${timestamp}.${rawBody}`);
  if (!timingSafeEqualHex(signature.toLowerCase(), expected)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }
  if (typeof event?.id !== 'string' || typeof event?.type !== 'string') {
    return new Response('Invalid event', { status: 400 });
  }

  const supportedEventTypes = [
    'checkout.session.completed',
    'checkout.session.expired',
    'checkout.session.async_payment_failed',
    'checkout.session.async_payment_succeeded',
    'payment_intent.succeeded',
    'payment_intent.canceled',
    'payment_intent.payment_failed',
    'charge.refunded'
  ];
  if (!supportedEventTypes.includes(event.type)) return new Response('OK', { status: 200 });

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: existingEvent, error: eventLookupError } = await admin
    .from('payment_webhook_events')
    .select('id, processed_at')
    .eq('provider', 'stripe')
    .eq('event_id', event.id)
    .maybeSingle();
  if (eventLookupError) return new Response('Unable to check webhook event', { status: 500 });
  if (existingEvent?.processed_at) return new Response('OK', { status: 200 });

  const object = event.data?.object;
  if (!object) return new Response('Invalid event object', { status: 400 });
  let providerPaymentId = typeof object.id === 'string' ? object.id : null;
  let verifiedObject = object;
  let retrieveUrl = null;

  if (event.type.startsWith('checkout.session.')) {
    retrieveUrl = `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(object.id)}`;
  } else if (event.type.startsWith('payment_intent.') || event.type === 'payment_intent.succeeded') {
    retrieveUrl = `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(object.id)}`;
  } else if (event.type.startsWith('charge.')) {
    retrieveUrl = `https://api.stripe.com/v1/charges/${encodeURIComponent(object.id)}`;
  }
  if (retrieveUrl) {
    const retrieval = await fetch(retrieveUrl, {
      headers: { Authorization: `Bearer ${stripeSecretKey}` },
      signal: AbortSignal.timeout(15_000)
    });
    if (!retrieval.ok) return new Response('Unable to verify Stripe object', { status: 502 });
    try {
      verifiedObject = await retrieval.json();
      providerPaymentId = typeof verifiedObject.id === 'string' ? verifiedObject.id : providerPaymentId;
    } catch {
      return new Response('Invalid Stripe response', { status: 502 });
    }
  }

  const orderId = verifiedObject.metadata?.order_id ??
    (typeof verifiedObject.client_reference_id === 'string' ? verifiedObject.client_reference_id : null);
  if (typeof orderId !== 'string' || !UUID_PATTERN.test(orderId)) {
    return new Response('Invalid payment reference', { status: 400 });
  }

  let verifiedStatus = 'pending';
  if (
    (event.type === 'checkout.session.completed' && verifiedObject.payment_status === 'paid') ||
    event.type === 'checkout.session.async_payment_succeeded' ||
    event.type === 'payment_intent.succeeded'
  ) {
    verifiedStatus = 'approved';
  } else if (
    event.type === 'checkout.session.expired' ||
    event.type === 'checkout.session.async_payment_failed' ||
    event.type === 'payment_intent.canceled' ||
    event.type === 'payment_intent.payment_failed'
  ) {
    verifiedStatus = event.type === 'checkout.session.expired' || event.type === 'payment_intent.canceled'
      ? 'cancelled'
      : 'rejected';
  } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.funds_withdrawn') {
    verifiedStatus = 'refunded';
  }

  const amount = event.type.startsWith('checkout.session.')
    ? verifiedObject.amount_total
    : event.type.startsWith('payment_intent.')
      ? verifiedObject.amount
      : verifiedObject.amount;
  if (
    event.type === 'charge.refunded' &&
    (!Number.isSafeInteger(verifiedObject.amount_refunded) ||
      verifiedObject.amount_refunded < 0 ||
      verifiedObject.amount_refunded > verifiedObject.amount)
  ) {
    return new Response('Invalid Stripe refund amount', { status: 400 });
  }
  const currency = typeof verifiedObject.currency === 'string' ? verifiedObject.currency.toUpperCase() : null;
  if (!Number.isSafeInteger(amount) || amount < 0) {
    return new Response('Invalid Stripe amount', { status: 400 });
  }
  if (!currency) return new Response('Invalid Stripe currency', { status: 400 });

  const { data: order, error: orderLookupError } = await admin
    .from('orders')
    .select('id, status, total_amount, currency')
    .eq('id', orderId)
    .maybeSingle();
  if (orderLookupError) return new Response('Unable to verify order', { status: 500 });
  if (!order) return new Response('Order not found', { status: 404 });
  const amountMatchesOrder = Math.round(amount) === Math.round(Number(order.total_amount));
  if (currency !== order.currency || !amountMatchesOrder) {
    return new Response('Payment amount or currency does not match order', { status: 409 });
  }

  if (!existingEvent) {
    const { error: eventInsertError } = await admin
      .from('payment_webhook_events')
      .insert({
        provider: 'stripe',
        event_id: event.id,
        event_type: event.type,
        provider_payment_id: providerPaymentId
      });
    if (eventInsertError) return new Response('Unable to record webhook event', { status: 500 });
  }

  const { data: existingPayment, error: paymentLookupError } = await admin
    .from('payments')
    .select('status')
    .eq('order_id', orderId)
    .eq('provider', 'stripe')
    .maybeSingle();
  if (paymentLookupError) return new Response('Unable to check payment status', { status: 500 });
  if (event.type === 'charge.refunded' && verifiedObject.amount_refunded < verifiedObject.amount) {
    verifiedStatus = existingPayment?.status ?? 'approved';
  }
  verifiedStatus = getVerifiedPaymentStatus(existingPayment?.status, verifiedStatus);

  const { error: paymentError } = await admin.from('payments').upsert({
    order_id: orderId,
    provider: 'stripe',
    provider_reference: providerPaymentId,
    status: verifiedStatus,
    amount: Number(order.total_amount),
    currency,
    metadata: {},
    updated_at: new Date().toISOString()
  }, { onConflict: 'order_id,provider' });
  if (paymentError) return new Response('Unable to save payment', { status: 500 });

  const { error: attemptError } = await admin.from('payment_attempts').upsert({
    order_id: orderId,
    provider: 'stripe',
    provider_reference: providerPaymentId,
    status: verifiedStatus,
    amount: Number(order.total_amount),
    currency,
    idempotency_key: `webhook:${event.id}`,
    metadata: {}
  }, { onConflict: 'order_id,provider,idempotency_key' });
  if (attemptError) return new Response('Unable to save payment attempt', { status: 500 });

  const nextOrderStatus = getVerifiedOrderStatus(order.status, verifiedStatus);
  const { error: orderError } = await admin
    .from('orders')
    .update({ status: nextOrderStatus, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (orderError) return new Response('Unable to update order', { status: 500 });
  const { error: eventUpdateError } = await admin
    .from('payment_webhook_events')
    .update({ processed_at: new Date().toISOString() })
    .eq('provider', 'stripe')
    .eq('event_id', event.id);
  if (eventUpdateError) return new Response('Unable to complete webhook event', { status: 500 });

  return new Response('OK', { status: 200 });
});
