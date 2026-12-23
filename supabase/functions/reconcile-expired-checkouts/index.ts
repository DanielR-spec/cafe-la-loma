import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { makeReconciliationEventId, sameSecret } from './reconciliation.mjs';
import { getRecoverableCheckoutUrl, withPaidAmount } from '../create-preference/mercado-pago-orders.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PAGE_SIZE = 50;
const MAX_CHECKOUTS_PER_RUN = 200;
const RUN_BUDGET_MS = 80_000;

type Scan = {
  scan_id: string; cursor: string | null; processed: number; failures: number;
  unacknowledged_failures: number; unresolved?: number;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isScan = (value: unknown): value is Scan => {
  return isRecord(value) && typeof value.scan_id === 'string' && UUID.test(value.scan_id) &&
    (value.cursor === null || (typeof value.cursor === 'string' && UUID.test(value.cursor))) &&
    typeof value.processed === 'number' && typeof value.failures === 'number' &&
    typeof value.unacknowledged_failures === 'number' &&
    Number.isSafeInteger(value.processed) && Number.isSafeInteger(value.failures) &&
    Number.isSafeInteger(value.unacknowledged_failures) &&
    value.processed >= 0 && value.failures >= 0 && value.failures <= value.processed &&
    value.unacknowledged_failures >= 0;
};

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const reconciliationSecret = Deno.env.get('RECONCILIATION_SECRET');
  const authorization = request.headers.get('x-reconciliation-secret');
  if (
    !reconciliationSecret ||
    !authorization ||
    !sameSecret(reconciliationSecret, authorization)
  ) return new Response('Unauthorized', { status: 401 });

  const mpAccessToken = Deno.env.get('MP_ACCESS_TOKEN');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!mpAccessToken || !supabaseUrl || !serviceRoleKey) {
    return new Response('Reconciliation is not configured', { status: 503 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: unresolved, error: flagError } = await admin.rpc(
    'flag_stale_mercado_pago_checkouts'
  );
  if (flagError || typeof unresolved !== 'number') {
    return new Response('Unable to flag uncertain checkouts', { status: 500 });
  }
  const { data: initialScan, error: scanError } = await admin.rpc('get_checkout_reconciliation_scan');
  if (scanError || !isScan(initialScan)) {
    return new Response('Unable to inspect reconciliation progress', { status: 500 });
  }
  let scan = initialScan;
  let processedThisRun = 0;
  const deadline = Date.now() + RUN_BUDGET_MS;
  const advance = async (nextCursor: string | null, orderId: string | null, failed: boolean, finished: boolean) => {
    const { data, error } = await admin.rpc('advance_checkout_reconciliation_scan', {
      p_scan_id: scan.scan_id,
      p_expected_cursor: scan.cursor,
      p_next_cursor: nextCursor,
      p_order_id: orderId,
      p_failed: failed,
      p_finished: finished
    });
    if (error || !isScan(data) || (finished &&
      (typeof data.unresolved !== 'number' || !Number.isSafeInteger(data.unresolved) || data.unresolved < 0))) return false;
    scan = data;
    return true;
  };
  const reconcile = async (checkout: { order_id: string; provider_reference: string; can_reconcile: boolean }) => {
    const fail = (reason: string, detail?: unknown) => {
      console.error('Unable to confirm payment', checkout.order_id, reason, detail ?? '');
      return false;
    };
    let providerResponse;
    try {
      providerResponse = await fetch(
        `https://api.mercadopago.com/v1/orders/${encodeURIComponent(checkout.provider_reference)}`,
        {
          headers: { Authorization: `Bearer ${mpAccessToken}` },
          signal: AbortSignal.timeout(10_000)
        }
      );
    } catch {
      return fail('provider_unreachable');
    }
    if (!providerResponse.ok) return fail('provider_status', providerResponse.status);

    let providerOrder;
    try {
      providerOrder = withPaidAmount(await providerResponse.json());
    } catch {
      return fail('invalid_provider_response');
    }
    if (
      providerOrder?.id !== checkout.provider_reference ||
      providerOrder?.external_reference !== checkout.order_id ||
      !checkout.can_reconcile
    ) {
      return fail('order_mismatch');
    }

    const eventId = await makeReconciliationEventId(providerOrder);
    const { data: result, error: reconcileError } = await admin.rpc('reconcile_mercado_pago_order', {
      p_event_id: eventId,
      p_event_type: 'scheduled_reconciliation',
      p_provider_order: providerOrder,
      p_checkout_url: getRecoverableCheckoutUrl(providerOrder)
    });
    if (!reconcileError && ['pending', 'approved', 'rejected', 'cancelled', 'refunded', 'duplicate'].includes(result)) return true;
    return fail('not_applied', {
      error: reconcileError?.message, result, status: providerOrder.status, detail: providerOrder.status_detail,
      currency: providerOrder.currency, country: providerOrder.country_code,
      total: providerOrder.total_amount, paid: providerOrder.total_paid_amount ?? null
    });
  };
  for (;;) {
    const { data: checkouts, error: lookupError } = await admin.rpc(
      'list_pending_mercado_pago_checkouts', { p_after: scan.cursor, p_limit: PAGE_SIZE }
    );
    if (lookupError || !Array.isArray(checkouts)) {
      return new Response('Unable to list pending checkouts', { status: 500 });
    }
    if (checkouts.length === 0) {
      if (!await advance(null, null, false, true)) {
        return new Response('Reconciliation progress changed or could not be saved', { status: 409 });
      }
      const { processed, failures, unacknowledged_failures } = scan;
      const unresolvedTotal = Math.max(unresolved, scan.unresolved ?? 0);
      if (failures || unresolvedTotal > 0 || unacknowledged_failures > 0) {
        console.error('Checkout reconciliation requires attention', { processed, failures, unresolved: unresolvedTotal, unacknowledged_failures });
      }
      return new Response(JSON.stringify({
        scanId: scan.scan_id, processed, failures, unresolved: unresolvedTotal, unacknowledgedFailures: unacknowledged_failures, incomplete: false
      }), {
        status: failures || unresolvedTotal > 0 || unacknowledged_failures > 0 ? 502 : 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    for (const checkout of checkouts) {
      if (typeof checkout?.attempt_id !== 'string' || !UUID.test(checkout.attempt_id) ||
        typeof checkout.order_id !== 'string' || !UUID.test(checkout.order_id) ||
        typeof checkout.provider_reference !== 'string' || !checkout.provider_reference ||
        typeof checkout.can_reconcile !== 'boolean' ||
        (scan.cursor !== null && checkout.attempt_id <= scan.cursor)) {
        return new Response('Invalid reconciliation page', { status: 500 });
      }
      if (Date.now() >= deadline || processedThisRun >= MAX_CHECKOUTS_PER_RUN) {
        const reason = Date.now() >= deadline ? 'time_budget' : 'run_limit';
        console.error('Checkout reconciliation scan incomplete', { processed: scan.processed, failures: scan.failures });
        return new Response(JSON.stringify({
          scanId: scan.scan_id, processed: scan.processed, failures: scan.failures, unresolved, incomplete: true, reason
        }), { status: 502, headers: { 'Content-Type': 'application/json' } });
      }
      const succeeded = await reconcile(checkout);
      if (!await advance(checkout.attempt_id, checkout.order_id, !succeeded, false)) {
        return new Response('Reconciliation progress changed or could not be saved', { status: 409 });
      }
      processedThisRun += 1;
    }
  }
});
