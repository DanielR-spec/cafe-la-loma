import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { verifyMercadoPagoSignature } from './mercado-pago-signature.mjs';
import { getRecoverableCheckoutUrl } from '../create-preference/mercado-pago-orders.mjs';

const jsonResponse = (message: string, status: number) =>
  new Response(message, { status, headers: { 'Content-Type': 'text/plain' } });

Deno.serve(async request => {
  if (request.method !== 'POST') return jsonResponse('Method not allowed', 405);

  const secret = Deno.env.get('MP_WEBHOOK_SECRET');
  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !mpAccessToken || !supabaseUrl || !serviceRoleKey) {
    return jsonResponse('Webhook is not configured', 503);
  }

  const requestId = request.headers.get('x-request-id');
  const signature = request.headers.get('x-signature');
  if (!requestId || !signature) return jsonResponse('Missing signature', 401);

  let verifiedSignature = false;
  try {
    verifiedSignature = await verifyMercadoPagoSignature({
      url: request.url,
      signature,
      requestId,
      secret
    });
  } catch {
    return jsonResponse('Invalid signature', 401);
  }
  if (!verifiedSignature) return jsonResponse('Invalid signature', 401);

  let notification;
  try {
    notification = await request.json();
  } catch {
    return jsonResponse('Invalid JSON', 400);
  }

  const resourceId = new URL(request.url).searchParams.get('data.id');
  const bodyId = notification?.data?.id;
  const normalizedBodyId = typeof bodyId === 'string'
    ? bodyId
    : typeof bodyId === 'number' && Number.isSafeInteger(bodyId)
      ? String(bodyId)
      : null;
  if (!resourceId || (bodyId !== undefined && normalizedBodyId !== resourceId)) {
    return jsonResponse('Notification resource id mismatch', 400);
  }

  if (notification?.type === 'payment') {
    if (!/^[0-9]+$/.test(resourceId)) return jsonResponse('Invalid payment id', 400);
    let response;
    try {
      response = await fetch(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(resourceId)}`,
        { headers: { Authorization: `Bearer ${mpAccessToken}` }, signal: AbortSignal.timeout(10_000) }
      );
    } catch {
      return jsonResponse('Unable to retrieve Mercado Pago payment', 502);
    }
    if (!response.ok) return jsonResponse('Unable to verify Mercado Pago payment', 502);
    let payment;
    try {
      payment = await response.json();
    } catch {
      return jsonResponse('Invalid Mercado Pago payment response', 502);
    }
    const paymentId = typeof payment?.id === 'string'
      ? payment.id
      : typeof payment?.id === 'number' && Number.isSafeInteger(payment.id)
        ? String(payment.id)
        : null;
    if (paymentId !== resourceId) return jsonResponse('Mercado Pago payment id mismatch', 409);

    console.error('Mercado Pago payment cannot be associated with an Order: provider contract unconfirmed');
    return jsonResponse('Payment-to-order association is not configured', 503);
  }

  if (notification?.type !== 'orders' && notification?.type !== 'order') {
    return jsonResponse('Unsupported Mercado Pago notification topic', 400);
  }
  const providerOrderId = resourceId;
  if (!/^ORD[a-z0-9]+$/i.test(providerOrderId)) {
    return jsonResponse('Missing or invalid order id', 400);
  }

  let providerResponse;
  try {
    providerResponse = await fetch(
      `https://api.mercadopago.com/v1/orders/${encodeURIComponent(providerOrderId)}`,
      {
        headers: { Authorization: `Bearer ${mpAccessToken}` },
        signal: AbortSignal.timeout(10_000)
      }
    );
  } catch {
    return jsonResponse('Unable to retrieve Mercado Pago order', 502);
  }
  if (!providerResponse.ok) return jsonResponse('Unable to verify Mercado Pago order', 502);

  let providerOrder;
  try {
    providerOrder = await providerResponse.json();
  } catch {
    return jsonResponse('Invalid Mercado Pago response', 502);
  }
  if (providerOrder?.id !== providerOrderId) {
    return jsonResponse('Mercado Pago order id mismatch', 409);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const eventId = typeof notification?.id === 'string' || typeof notification?.id === 'number'
    ? String(notification.id)
    : requestId;
  const { data, error } = await admin.rpc('reconcile_mercado_pago_order', {
    p_event_id: eventId,
    p_event_type: typeof notification?.action === 'string'
      ? notification.action
      : typeof notification?.type === 'string'
        ? notification.type
        : 'order',
    p_provider_order: providerOrder,
    p_checkout_url: getRecoverableCheckoutUrl(providerOrder)
  });
  if (error || !data) return jsonResponse('Unable to reconcile Mercado Pago order', 500);

  return jsonResponse('OK', 200);
});
