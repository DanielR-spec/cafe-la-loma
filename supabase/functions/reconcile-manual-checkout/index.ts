import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { isUuid } from '../create-preference/checkout-idempotency.mjs';
import { getRecoverableCheckoutUrl, withPaidAmount } from '../create-preference/mercado-pago-orders.mjs';

const respond = (body: unknown, status: number) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' }
});

Deno.serve(async request => {
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN');
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !mpAccessToken) {
    return respond({ error: 'Manual reconciliation is not configured' }, 503);
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respond({ error: 'Authentication required' }, 401);

  const auth = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: { user }, error: authError } = await auth.auth.getUser(token);
  if (authError || !user) return respond({ error: 'Authentication required' }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('id').eq('id', user.id).eq('role', 'admin').maybeSingle();
  if (profileError) return respond({ error: 'Unable to verify operator permissions' }, 500);
  if (!profile) return respond({ error: 'Administrator required' }, 403);

  let payload;
  try {
    const body = await request.text();
    if (body.length > 4096) return respond({ error: 'Request is too large' }, 413);
    payload = JSON.parse(body);
  } catch {
    return respond({ error: 'Invalid JSON body' }, 400);
  }
  const { orderId, providerOrderId, action, scanId } = payload ?? {};
  if (action === 'acknowledge_scan') {
    if (!isUuid(scanId)) return respond({ error: 'Invalid scan identifier' }, 400);
    const { data, error } = await admin.rpc('acknowledge_checkout_reconciliation_report', {
      p_scan_id: scanId, p_actor_id: user.id
    });
    if (error || data !== 'acknowledged') {
      console.error('Unable to acknowledge reconciliation report', error?.code);
      return respond({ error: 'Unable to acknowledge reconciliation report' }, error?.code === 'P0001' ? 409 : 500);
    }
    return respond({ status: data }, 200);
  }
  if (!isUuid(orderId)) return respond({ error: 'Invalid order identifier' }, 400);
  if (action === 'release_unclaimed') {
    const { data, error } = await admin.rpc('release_unclaimed_checkout', {
      p_order_id: orderId,
      p_actor_id: user.id
    });
    if (error) {
      if (error.code === 'P0001' || error.code === '22023') {
        return respond({ error: 'Checkout cannot be safely released' }, 409);
      }
      console.error('Unable to release unclaimed checkout', error.code);
      return respond({ error: 'Unable to release checkout' }, 500);
    }
    if (data !== 'released') return respond({ error: 'Unable to release checkout' }, 500);
    return respond({ status: data }, 200);
  }
  if (action !== undefined || typeof providerOrderId !== 'string' ||
    !/^ORD[A-Z0-9]+$/i.test(providerOrderId)) {
    return respond({ error: 'Invalid order identifiers' }, 400);
  }

  const { data: checkout, error: checkoutError } = await admin.from('checkout_requests')
    .select('order_id, status, provider_reference')
    .eq('order_id', orderId).eq('provider', 'mercado_pago').maybeSingle();
  if (checkoutError) return respond({ error: 'Unable to inspect checkout' }, 500);
  if (!checkout || checkout.status !== 'manual_review') {
    return respond({ error: 'Checkout is not awaiting manual review' }, 409);
  }
  if (checkout.provider_reference && checkout.provider_reference !== providerOrderId) {
    return respond({ error: 'Provider order does not match the recorded reference' }, 409);
  }

  let providerResponse;
  try {
    providerResponse = await fetch(
      `https://api.mercadopago.com/v1/orders/${encodeURIComponent(providerOrderId)}`,
      { headers: { Authorization: `Bearer ${mpAccessToken}` }, signal: AbortSignal.timeout(10_000) }
    );
  } catch {
    return respond({ error: 'Provider order could not be verified' }, 502);
  }
  if (!providerResponse.ok) return respond({ error: 'Provider order could not be verified' }, 502);

  let providerOrder;
  try {
    providerOrder = withPaidAmount(await providerResponse.json());
  } catch {
    return respond({ error: 'Provider returned an invalid response' }, 502);
  }
  if (providerOrder?.id !== providerOrderId || providerOrder?.external_reference !== orderId) {
    return respond({ error: 'Provider order does not match the local order' }, 409);
  }

  const eventId = `manual:${crypto.randomUUID()}`;
  const { data: result, error: reconcileError } = await admin.rpc('reconcile_mercado_pago_order', {
    p_event_id: eventId,
    p_event_type: 'manual_reconciliation',
    p_provider_order: providerOrder,
    p_actor_id: user.id,
    p_checkout_url: getRecoverableCheckoutUrl(providerOrder)
  });
  if (reconcileError || !result) return respond({ error: 'Unable to reconcile order' }, 500);
  if (result === 'manual_review') return respond({ status: result }, 409);
  if (!['pending', 'approved', 'rejected', 'cancelled', 'refunded'].includes(result)) {
    console.error('Unexpected manual reconciliation result', result);
    return respond({ error: 'Reconciliation outcome needs review' }, 409);
  }
  return respond({ status: result }, 200);
});
