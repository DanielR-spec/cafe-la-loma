import { createClient } from 'npm:@supabase/supabase-js@2';
import { paymentMatchesOrder, toMinorUnits } from './payment-validation.mjs';

const textEncoder = new TextEncoder();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const hex = async (key: string, message: string) => {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(message));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
};

Deno.serve(async request => {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const secret = Deno.env.get('MP_WEBHOOK_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !supabaseUrl || !serviceRoleKey) {
    return new Response('Webhook is not configured', { status: 503 });
  }

  const signatureHeader = request.headers.get('x-signature');
  const requestId = request.headers.get('x-request-id');
  if (!signatureHeader || !requestId) {
    return new Response('Missing signature', { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const rawDataId = body?.data?.id ?? body?.id;
  const dataId = typeof rawDataId === 'number' && Number.isSafeInteger(rawDataId)
    ? String(rawDataId)
    : rawDataId;
  if (typeof dataId !== 'string' || !/^\d+$/.test(dataId)) {
    return new Response('Missing or invalid payment id', { status: 400 });
  }

  const parts = Object.fromEntries(signatureHeader.split(',').map(part => {
    const [key, value] = part.split('=').map(item => item?.trim());
    return [key, value];
  }));
  if (!/^\d+$/.test(parts.ts ?? '') || !/^[a-f\d]{64}$/i.test(parts.v1 ?? '')) {
    return new Response('Invalid signature', { status: 401 });
  }
  const signedPayload = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const expected = await hex(secret, signedPayload);
  if (parts.v1.toLowerCase() !== expected) {
    return new Response('Invalid signature', { status: 401 });
  }

  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN');
  if (!mpAccessToken) return new Response('Payment provider is not configured', { status: 503 });

  const paymentResponse = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
    headers: { Authorization: `Bearer ${mpAccessToken}` },
    signal: AbortSignal.timeout(15_000)
  });
  if (!paymentResponse.ok) return new Response('Unable to verify payment', { status: 502 });
  let payment;
  try {
    payment = await paymentResponse.json();
  } catch {
    return new Response('Invalid payment response', { status: 502 });
  }

  const orderId = payment.external_reference;
  if (
    String(payment.id) !== dataId ||
    typeof orderId !== 'string' ||
    !UUID_PATTERN.test(orderId)
  ) {
    return new Response('Invalid payment reference', { status: 400 });
  }

  const statusByPaymentStatus = {
    approved: 'paid',
    pending: 'pending',
    in_process: 'pending',
    rejected: 'cancelled',
    cancelled: 'cancelled',
    refunded: 'refunded',
    charged_back: 'refunded'
  };
  const paymentStatusByPaymentStatus = {
    approved: 'approved',
    pending: 'pending',
    in_process: 'pending',
    rejected: 'rejected',
    cancelled: 'cancelled',
    refunded: 'refunded',
    charged_back: 'refunded'
  };
  if (!Object.hasOwn(statusByPaymentStatus, payment.status)) {
    return new Response('Unsupported payment status', { status: 200 });
  }
  const nextStatus = statusByPaymentStatus[payment.status];

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: order, error: orderLookupError } = await admin
    .from('orders')
    .select('id, total_amount, currency')
    .eq('id', orderId)
    .maybeSingle();
  if (orderLookupError) return new Response('Unable to verify order', { status: 500 });
  if (!order) return new Response('Order not found', { status: 404 });
  if (!paymentMatchesOrder(payment, order)) {
    return new Response('Payment amount or currency does not match order', { status: 409 });
  }

  const amountInMinorUnits = toMinorUnits(payment.transaction_amount);
  const { error: paymentError } = await admin.from('payments').upsert({
    order_id: orderId,
    provider: 'mercado_pago',
    provider_reference: String(payment.id),
    status: paymentStatusByPaymentStatus[payment.status],
    amount: amountInMinorUnits / 100,
    metadata: {},
    updated_at: new Date().toISOString()
  }, { onConflict: 'order_id,provider' });
  if (paymentError) return new Response('Unable to save payment', { status: 500 });

  const { error: orderError } = await admin.from('orders')
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (orderError) return new Response('Unable to update order', { status: 500 });

  return new Response('OK', { status: 200 });
});
